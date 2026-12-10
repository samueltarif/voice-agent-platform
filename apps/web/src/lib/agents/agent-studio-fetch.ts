import { agentStudioOrgHeaders } from './agent-studio-org-header.js';

const ORG_PATH = /^\/orgs\/([^/]+)(?:\/|$)/;

/**
 * Organização EXIBIDA pela tela, lida da URL (`/orgs/<slug>/...`). Uma aba
 * antiga mantém a URL da organização que mostra; se outra aba trocar a
 * organização ativa, o BFF recusa a mutação (409) em vez de aplicá-la à
 * organização errada (AGY-05).
 */
export function screenOrganizationSlug(pathname: string | undefined): string | undefined {
  const match = pathname ? ORG_PATH.exec(pathname) : null;
  return match?.[1] ? decodeURIComponent(match[1]) : undefined;
}

/** `fetch` do Agent Studio com a organização da tela no cabeçalho. */
export function agentStudioFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const pathname = typeof window === 'undefined' ? undefined : window.location.pathname;
  const headers = new Headers(init.headers);
  for (const [name, value] of Object.entries(
    agentStudioOrgHeaders(screenOrganizationSlug(pathname)),
  )) {
    headers.set(name, value);
  }
  return fetch(input, { ...init, headers });
}
