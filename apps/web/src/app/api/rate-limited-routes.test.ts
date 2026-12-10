// P2 da revisão da #188: limites nas três rotas que tinham ficado de fora.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getServerOrganizationContext } from '../../lib/organization/server-organization-context.js';
import { getInternalApiClient } from '../../lib/api/api-client-factory.js';
import { auth } from '../../lib/auth/auth.js';
import { switchOrganizationService } from '../../lib/organization/switch-organization-service.js';
import { bffRateLimiter } from '../../lib/http/fixed-window-rate-limiter.js';
import { POST as ingest } from './knowledge/documents/route.js';
import { POST as archive } from './knowledge/documents/[documentId]/archive/route.js';
import { POST as switchOrg } from './organization/switch/route.js';

vi.mock('../../lib/organization/server-organization-context.js');
vi.mock('../../lib/api/api-client-factory.js', () => ({
  getInternalApiClient: vi.fn(),
  getBootstrapApiClient: vi.fn(() => ({})),
}));
vi.mock('../../lib/auth/auth.js', () => ({ auth: { api: { getSession: vi.fn() } } }));
vi.mock('../../lib/organization/switch-organization-service.js', () => ({
  switchOrganizationService: { switchOrganization: vi.fn() },
}));

const DOC = '22222222-2222-4222-8222-222222222222';
const ORIGIN = 'http://localhost:3000';

function asUser(userId: string, organizationId = 'org-1', slug = 'org-a'): void {
  vi.mocked(getServerOrganizationContext).mockResolvedValue({
    status: 'RESOLVED',
    context: { organizationId, slug, name: 'Org', role: 'OWNER' as never },
    availableOrganizations: [],
    user: { id: userId, email: `${userId}@example.com` },
  });
  vi.mocked(auth.api.getSession).mockResolvedValue({
    user: { id: userId },
    session: { id: 's', userId },
  } as never);
}

function post(path: string, body: unknown, slug = 'org-a'): NextRequest {
  return new NextRequest(`${ORIGIN}${path}`, {
    method: 'POST',
    headers: {
      host: 'localhost:3000',
      origin: ORIGIN,
      'content-type': 'application/json',
      'x-knowledge-org-slug': slug,
    },
    body: JSON.stringify(body),
  });
}

const INGEST_BODY = {
  title: 'Catálogo',
  source: { sourceType: 'PRODUCT_MANUAL', locator: 'catalogo.md' },
  rawText: 'Telas mosquiteiras sob medida.',
};

const ROUTES = {
  ingest: {
    max: 10,
    call: (slug?: string) => ingest(post('/api/knowledge/documents', INGEST_BODY, slug)),
    okStatus: 201,
  },
  archive: {
    max: 60,
    call: (slug?: string) =>
      archive(post(`/api/knowledge/documents/${DOC}/archive`, {}, slug), {
        params: Promise.resolve({ documentId: DOC }),
      }),
    okStatus: 200,
  },
  switch: {
    max: 20,
    call: () => switchOrg(post('/api/organization/switch', { slug: 'org-b' })),
    okStatus: 200,
  },
} as const;

beforeEach(() => {
  vi.clearAllMocks();
  bffRateLimiter.clear();
  const request = vi.fn().mockResolvedValue({ id: DOC });
  vi.mocked(getInternalApiClient).mockReturnValue({ request } as never);
  vi.mocked(switchOrganizationService.switchOrganization).mockResolvedValue({
    success: true,
    organization: { slug: 'org-b', name: 'Org B' },
  });
});

describe.each(Object.entries(ROUTES))('limite em %s', (_name, route) => {
  it('funciona normalmente até o limite e recusa o excedente com 429 e Retry-After', async () => {
    asUser('u1');
    for (let i = 0; i < route.max; i += 1) {
      expect((await route.call()).status).toBe(route.okStatus);
    }
    const blocked = await route.call();
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(await blocked.json()).toMatchObject({ code: 'RATE_LIMITED' });
  });

  it('isola usuários: o limite de um não afeta outro', async () => {
    asUser('u1');
    for (let i = 0; i <= route.max; i += 1) await route.call();
    asUser('u2');
    expect((await route.call()).status).toBe(route.okStatus);
  });
});

describe.each([
  ['ingest', ROUTES.ingest],
  ['archive', ROUTES.archive],
] as const)('limite em %s isola organizações', (_name, route) => {
  it('o mesmo usuário em outra organização tem limite próprio', async () => {
    asUser('u1', 'org-1', 'org-a');
    for (let i = 0; i <= route.max; i += 1) await route.call('org-a');
    asUser('u1', 'org-2', 'org-b');
    expect((await route.call('org-b')).status).toBe(route.okStatus);
  });
});
