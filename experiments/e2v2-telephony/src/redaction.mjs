/**
 * E2-V — remoção de credenciais de TUDO o que é registrado ou exportado
 * (registro da página, JSONL do webhook, linha do tempo).
 * Três camadas:
 * 1. chaves com nome de credencial (token, secret, password, api key, public
 *    key, authorization, cookie, signature, credential) → `[REDACTED]`;
 * 2. objetos `header`/`headers` (ex.: cabeçalhos de ferramenta no
 *    `agent_config` enviado à Millis, ecoados em eventos) → todos os valores
 *    removidos, mantendo só os nomes;
 * 3. valores secretos conhecidos (chave pública digitada, token do webhook)
 *    → removidos de QUALQUER texto, inclusive mensagens de erro e query,
 *    também na forma codificada para URL;
 * 4. (10/12/2026, AGY-15) padrões em texto: `Basic`/`Bearer` + credencial,
 *    parâmetros de URL com nome de credencial (`t`, `token`, `key`, `secret`,
 *    `sig`, `signature`, `auth`, `credential`, `password`) e blocos de chave
 *    privada PEM; texto codificado para URL é decodificado antes da busca.
 *    Chaves `private_key`/`privateKey` também são credenciais.
 */

const SECRET_KEY =
  /(token|secret|passw(or)?d|api[_-]?key|public[_-]?key|private[_-]?key|authori[sz]ation|cookie|signature|credential)/i;
const HEADER_KEY = /^headers?$/i;
export const REDACTED = '[REDACTED]';

const PATTERNS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, REDACTED],
  [/\b(Basic|Bearer)\s+[A-Za-z0-9+/=._~-]{6,}/gi, `$1 ${REDACTED}`],
  [
    /([?&#;](?:t|token|key|secret|sig|signature|auth|credential|password|passwd)=)[^&#\s"']+/gi,
    `$1${REDACTED}`,
  ],
];

function scrubKnown(text, secrets) {
  let out = text;
  for (const secret of secrets) {
    if (!secret || secret.length < 8) continue;
    for (const form of new Set([secret, encodeURIComponent(secret)]))
      out = out.split(form).join(REDACTED);
  }
  return out;
}

function scrubPatterns(text) {
  return PATTERNS.reduce((out, [re, replacement]) => out.replace(re, replacement), text);
}

function scrubString(text, secrets) {
  let out = scrubPatterns(scrubKnown(text, secrets));
  if (/%[0-9a-f]{2}/i.test(out)) {
    // Texto codificado para URL: busca na forma decodificada; se algo for removido, devolve a
    // forma decodificada já redigida (o registro perde a codificação, nunca o sigilo).
    let decoded = null;
    try {
      decoded = decodeURIComponent(out);
    } catch {
      decoded = null;
    }
    if (decoded !== null) {
      const scrubbed = scrubPatterns(scrubKnown(decoded, secrets));
      if (scrubbed !== decoded) out = scrubbed;
    }
  }
  return out;
}

export function redact(value, secrets = []) {
  if (typeof value === 'string') return scrubString(value, secrets);
  if (Array.isArray(value)) return value.map((item) => redact(item, secrets));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, v]) => {
      if (SECRET_KEY.test(key)) return [key, REDACTED];
      if (HEADER_KEY.test(key) && v && typeof v === 'object' && !Array.isArray(v)) {
        return [key, Object.fromEntries(Object.keys(v).map((name) => [name, REDACTED]))];
      }
      return [key, redact(v, secrets)];
    }),
  );
}
