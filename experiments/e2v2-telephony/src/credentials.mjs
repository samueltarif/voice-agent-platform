/**
 * E2-V2 — credenciais POR TENTATIVA (estratégia de
 * `PHASE_8_FIRST_LIVE_CALL_WSS_AND_SCHEDULING_DECISIONS.md` §4):
 * - geradas no preparo da tentativa; o laboratório guarda só o HASH;
 * - várias chamadas de ferramenta na mesma sessão (não é token de uso único);
 * - expiram (prazo da ligação + margem) e são revogáveis;
 * - comparação em tempo constante.
 * Três segredos independentes por tentativa: ferramentas (cabeçalho),
 * relatório (query `t` e, na variante objeto, cabeçalho) e status da Twilio.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const TOOL_CREDENTIAL_HEADER = 'x-vap-attempt-credential';
export const REPORT_CREDENTIAL_HEADER = 'x-vap-report-credential';
export const MIN_SECRET_LENGTH = 32;

export const newSecret = () => randomBytes(32).toString('base64url');
export const hashSecret = (value) =>
  createHash('sha256')
    .update(String(value ?? ''))
    .digest('hex');

export function sameHash(givenPlain, expectedHash) {
  if (typeof givenPlain !== 'string' || givenPlain.length < MIN_SECRET_LENGTH) return false;
  const a = Buffer.from(hashSecret(givenPlain), 'hex');
  const b = Buffer.from(String(expectedHash), 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Segredos em texto (só no processo que prepara a ligação) + forma pública (hashes). */
export function issueAttemptSecrets({ ttlSeconds, now = Date.now() }) {
  const plain = { tool: newSecret(), report: newSecret(), status: newSecret() };
  const expiresAt = new Date(now + ttlSeconds * 1000).toISOString();
  return {
    plain,
    registration: {
      toolHash: hashSecret(plain.tool),
      reportHash: hashSecret(plain.report),
      statusHash: hashSecret(plain.status),
      expiresAt,
    },
  };
}

/** Situação da credencial: `VALID`, `EXPIRED` ou `REVOKED` (desconhecida é tratada fora). */
export function credentialState(attempt, now = Date.now()) {
  if (attempt.revokedAt) return 'REVOKED';
  if (Date.parse(attempt.expiresAt) <= now) return 'EXPIRED';
  return 'VALID';
}
