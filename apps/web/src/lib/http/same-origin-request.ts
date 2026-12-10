/**
 * AGY-05 (DEC-082): verificação ÚNICA de origem para todo o BFF (agentes,
 * operações, Base de Conhecimento e organização).
 *
 * - `Sec-Fetch-Site: cross-site` → recusa.
 * - Sem `Origin`: só métodos seguros (GET/HEAD); mutação sem `Origin` é
 *   recusada (navegadores sempre enviam `Origin` em POST/PATCH/DELETE).
 * - Produção: a origem precisa estar na lista configurada (BETTER_AUTH_URL,
 *   NEXT_PUBLIC_APP_URL, APP_URL, TRUSTED_HOSTS). `Host` e `X-Forwarded-Host`
 *   são ignorados, pois podem ser forjados quando não há proxy confiável.
 * - Fora de produção: a origem precisa coincidir com o `Host` (ou com o
 *   `X-Forwarded-Host`, apenas quando ele próprio é um host confiável).
 */

interface RequestLike {
  readonly method: string;
  readonly headers: { get(name: string): string | null };
}

const SAFE_METHODS = new Set(['GET', 'HEAD']);
const DEV_LOOPBACK_HOSTS = ['localhost', 'localhost:3000', '127.0.0.1', '127.0.0.1:3000'];

function extractHost(urlStr?: string): string | null {
  if (!urlStr) return null;
  try {
    return new URL(urlStr).host.toLowerCase();
  } catch {
    return null;
  }
}

export function getTrustedHosts(env: NodeJS.ProcessEnv = process.env): Set<string> {
  const hosts = new Set<string>();
  for (const urlStr of [env.BETTER_AUTH_URL, env.NEXT_PUBLIC_APP_URL, env.APP_URL]) {
    const host = extractHost(urlStr);
    if (host) hosts.add(host);
  }
  for (const raw of (env.TRUSTED_HOSTS ?? '').split(',')) {
    const trimmed = raw.trim().toLowerCase();
    if (trimmed) hosts.add(trimmed);
  }
  if (env.NODE_ENV !== 'production') DEV_LOOPBACK_HOSTS.forEach((host) => hosts.add(host));
  return hosts;
}

function parseOriginHost(origin: string): string | null {
  try {
    const url = new URL(origin);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.host.toLowerCase();
  } catch {
    return null;
  }
}

function isAllowedMissingOrigin(req: RequestLike): boolean {
  if (!SAFE_METHODS.has(req.method.toUpperCase())) return false;
  const fetchSite = req.headers.get('sec-fetch-site');
  return !fetchSite || fetchSite === 'same-origin' || fetchSite === 'same-site';
}

function matchesRequestHost(req: RequestLike, originHost: string, trusted: Set<string>): boolean {
  const forwarded = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim().toLowerCase();
  if (forwarded) return trusted.has(forwarded) && originHost === forwarded;
  const host = req.headers.get('host')?.toLowerCase();
  return Boolean(host && originHost === host);
}

export function isSameOriginRequest(
  req: RequestLike,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (req.headers.get('sec-fetch-site') === 'cross-site') return false;

  const origin = req.headers.get('origin');
  if (!origin) return isAllowedMissingOrigin(req);

  const originHost = parseOriginHost(origin);
  if (!originHost) return false;

  const trusted = getTrustedHosts(env);
  if (env.NODE_ENV === 'production') return trusted.has(originHost);
  return matchesRequestHost(req, originHost, trusted);
}
