import { afterEach, describe, expect, it, vi } from 'vitest';
import { agentStudioFetch, screenOrganizationSlug } from './agent-studio-fetch.js';
import { AGENT_STUDIO_ORG_HEADER } from './agent-studio-org-header.js';

describe('agentStudioFetch (AGY-05)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('extrai a organização exibida da URL', () => {
    expect(screenOrganizationSlug('/orgs/qualitec/agents/abc')).toBe('qualitec');
    expect(screenOrganizationSlug('/orgs/qualitec')).toBe('qualitec');
    expect(screenOrganizationSlug('/dashboard')).toBeUndefined();
    expect(screenOrganizationSlug(undefined)).toBeUndefined();
  });

  it('envia o cabeçalho da organização da tela sem perder os demais', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('window', { location: { pathname: '/orgs/org-a/agents/1' } });
    await agentStudioFetch('/api/agents/1/archive', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    const headers = fetchMock.mock.calls[0]![1].headers as Headers;
    expect(headers.get(AGENT_STUDIO_ORG_HEADER)).toBe('org-a');
    expect(headers.get('content-type')).toBe('application/json');
  });
});
