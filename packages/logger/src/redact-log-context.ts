/**
 * AGY-06 (DEC-082): redação de segredos e dados pessoais antes de qualquer
 * registro. Duas camadas:
 * - por CHAVE: valores de campos sensíveis (autorização, cookies, tokens,
 *   senhas, chaves, DSNs, assinaturas) viram `[REDACTED]`;
 * - por VALOR: em qualquer texto, Bearer/Basic, JWT, chaves PEM, credenciais
 *   em URL, parâmetros sensíveis de URL, e-mails e telefones E.164 são
 *   mascarados.
 * O resultado preserva a forma do contexto (útil para diagnóstico).
 */
export const REDACTED = '[REDACTED]';

const SENSITIVE_KEY =
  /^(authorization|proxy-authorization|cookie|set-cookie|x-twilio-signature|x-api-key|api[-_]?key|apikey|token|access[-_]?token|refresh[-_]?token|id[-_]?token|session[-_]?token|secret|client[-_]?secret|password|passwd|pwd|private[-_]?key|privatekey|jwk|jwks|signature|dsn|database[-_]?url|connection[-_]?string|connectionstring|credentials?)$/i;
const SENSITIVE_KEY_SUFFIX =
  /(token|secret|password|passwd|apikey|api_key|privatekey|private_key|signature|dsn)$/i;

const VALUE_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, REDACTED],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, `$1 ${REDACTED}`],
  [/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g, REDACTED],
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s:/@]+:[^\s@/]+@/gi, `$1${REDACTED}@`],
  [
    /([?&](?:t|token|access_token|key|api_key|apikey|secret|sig|signature|auth|credential|password|passwd)=)[^&#\s]*/gi,
    `$1${REDACTED}`,
  ],
  [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[EMAIL]'],
  [/\+\d[\d\s().-]{8,18}\d/g, '[PHONE]'],
];

const MAX_DEPTH = 8;

export function isSensitiveLogKey(key: string): boolean {
  return SENSITIVE_KEY.test(key) || SENSITIVE_KEY_SUFFIX.test(key);
}

export function redactLogText(text: string): string {
  return VALUE_PATTERNS.reduce(
    (acc, [pattern, replacement]) => acc.replace(pattern, replacement),
    text,
  );
}

export function redactLogValue(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return redactLogText(value);
  if (value === null || typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH) return '[TRUNCATED]';
  if (Array.isArray(value)) return value.map((item) => redactLogValue(item, depth + 1));
  if (value instanceof Error) return { name: value.name, message: redactLogText(value.message) };
  return redactLogObject(value as Record<string, unknown>, depth);
}

function redactLogObject(value: Record<string, unknown>, depth: number): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    result[key] = isSensitiveLogKey(key) ? REDACTED : redactLogValue(child, depth + 1);
  }
  return result;
}
