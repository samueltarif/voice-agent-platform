/**
 * AGY-05 (DEC-082): slug da organização EXIBIDA no Agent Studio. O BFF compara
 * com a organização ativa no servidor e recusa mutações quando divergem (troca
 * de organização em outra aba). Não concede autorização: o RBAC é revalidado
 * na API.
 */
export const AGENT_STUDIO_ORG_HEADER = 'x-agent-studio-org-slug';

export function agentStudioOrgHeaders(orgSlug: string | undefined): Record<string, string> {
  return orgSlug ? { [AGENT_STUDIO_ORG_HEADER]: orgSlug } : {};
}
