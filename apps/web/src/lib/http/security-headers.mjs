/**
 * AUD-08 (DEC-082): cabeçalhos de segurança de todas as respostas do web.
 * A CSP restringe enquadramento, `base-uri`, formulários e plugins sem exigir
 * nonce nos scripts do Next (o endurecimento de `script-src` fica para a
 * exposição pública, SECURITY.md §11). HSTS só em produção (HTTPS).
 */
const CONTENT_SECURITY_POLICY = [
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

/** @param {string | undefined} nodeEnv */
export function buildSecurityHeaders(nodeEnv) {
  const headers = [
    { key: 'Content-Security-Policy', value: CONTENT_SECURITY_POLICY },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  ];
  if (nodeEnv === 'production') {
    headers.push({
      key: 'Strict-Transport-Security',
      value: 'max-age=31536000; includeSubDomains',
    });
  }
  return headers;
}
