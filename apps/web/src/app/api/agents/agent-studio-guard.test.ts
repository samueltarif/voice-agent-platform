import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { getServerOrganizationContext } from '../../../lib/organization/server-organization-context.js';
import { getInternalApiClient } from '../../../lib/api/api-client-factory.js';
import { bffRateLimiter } from '../../../lib/http/fixed-window-rate-limiter.js';
import {
  AGENT_STUDIO_BODY_MAX_BYTES,
  readAgentStudioJson,
  resolveAgentStudioTenant,
} from './agent-studio-guard.js';

vi.mock('../../../lib/organization/server-organization-context.js');
vi.mock('../../../lib/api/api-client-factory.js');

const ACCESS = { canAccess: (role: string) => role === 'ADMIN', forbiddenMessage: 'Proibido.' };

function req(method: string, headers: Record<string, string> = {}, body?: string): NextRequest {
  return new NextRequest('http://localhost:3000/api/agents/x', {
    method,
    headers: { host: 'localhost:3000', origin: 'http://localhost:3000', ...headers },
    ...(body === undefined ? {} : { body }),
  });
}

async function codeOf(result: unknown): Promise<{ status: number; code: string }> {
  expect(result).toBeInstanceOf(NextResponse);
  const res = result as NextResponse;
  return { status: res.status, code: ((await res.json()) as { code: string }).code };
}

beforeEach(() => {
  vi.clearAllMocks();
  bffRateLimiter.clear();
  vi.mocked(getInternalApiClient).mockReturnValue({ request: vi.fn() } as never);
  vi.mocked(getServerOrganizationContext).mockResolvedValue({
    status: 'RESOLVED',
    context: { organizationId: 'org-1', slug: 'org-a', name: 'Org A', role: 'ADMIN' as never },
    availableOrganizations: [],
    user: { id: 'u1', email: 'u@example.com' },
  });
});

describe('resolveAgentStudioTenant (AGY-05, AUD-08)', () => {
  it('mutação sem a organização da tela → 400 ORG_CONTEXT_REQUIRED', async () => {
    expect(await codeOf(await resolveAgentStudioTenant(req('POST'), ACCESS))).toEqual({
      status: 400,
      code: 'ORG_CONTEXT_REQUIRED',
    });
  });

  it('organização trocada em outra aba → 409 ORG_CONTEXT_MISMATCH, sem chamar a API', async () => {
    const result = await resolveAgentStudioTenant(
      req('PATCH', { 'x-agent-studio-org-slug': 'org-b' }),
      ACCESS,
    );
    expect(await codeOf(result)).toEqual({ status: 409, code: 'ORG_CONTEXT_MISMATCH' });
    expect(getInternalApiClient).not.toHaveBeenCalled();
  });

  it('leitura sem cabeçalho é aceita; com cabeçalho divergente, recusada', async () => {
    expect(await resolveAgentStudioTenant(req('GET'), ACCESS)).not.toBeInstanceOf(NextResponse);
    const mismatch = await resolveAgentStudioTenant(
      req('GET', { 'x-agent-studio-org-slug': 'org-b' }),
      ACCESS,
    );
    expect((await codeOf(mismatch)).status).toBe(409);
  });

  it('organização da tela igual à ativa → acesso liberado', async () => {
    const tenant = await resolveAgentStudioTenant(
      req('POST', { 'x-agent-studio-org-slug': 'org-a' }),
      ACCESS,
    );
    expect(tenant).not.toBeInstanceOf(NextResponse);
  });

  it('origem forjada é recusada antes de consultar a sessão', async () => {
    const result = await resolveAgentStudioTenant(
      req('POST', { origin: 'https://attacker.example', 'x-agent-studio-org-slug': 'org-a' }),
      ACCESS,
    );
    expect((await codeOf(result)).status).toBe(403);
    expect(getServerOrganizationContext).not.toHaveBeenCalled();
  });

  it('limite de mutações por usuário → 429 com Retry-After', async () => {
    const headers = { 'x-agent-studio-org-slug': 'org-a' };
    for (let i = 0; i < 60; i += 1) await resolveAgentStudioTenant(req('POST', headers), ACCESS);
    const blocked = (await resolveAgentStudioTenant(req('POST', headers), ACCESS)) as NextResponse;
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
  });
});

describe('readAgentStudioJson (AGY-08)', () => {
  it('corpo acima do teto → 413; JSON inválido → 400; vazio sinalizado', async () => {
    const big = JSON.stringify({ x: 'a'.repeat(AGENT_STUDIO_BODY_MAX_BYTES) });
    const tooLarge = await readAgentStudioJson(req('POST', {}, big));
    expect(tooLarge.ok ? 0 : tooLarge.response.status).toBe(413);
    const invalid = await readAgentStudioJson(req('POST', {}, '{'));
    expect(invalid.ok ? 0 : invalid.response.status).toBe(400);
    expect(await readAgentStudioJson(req('POST', {}, ''))).toMatchObject({ ok: true, empty: true });
  });
});
