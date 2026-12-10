/**
 * E2-V2 — registro das tentativas e correlação Twilio ↔ Millis ↔ tentativa,
 * resolvida SÓ no laboratório (servidor), nunca pelo que o modelo declara.
 *
 * Ferramentas: a credencial do cabeçalho identifica a tentativa; o primeiro
 * `session_id` visto vincula a sessão. Recusas (offline, `test/correlation`):
 * - `UNKNOWN_CREDENTIAL` / `EXPIRED` / `REVOKED`;
 * - `SESSION_MISMATCH`: credencial da tentativa A com outra sessão
 *   (cruzamento entre sessões);
 * - `AMBIGUOUS`: a mesma sessão reivindicada por duas tentativas — ambas
 *   ficam em quarentena.
 * Relatório: candidatos por `session_id`, `agent_id` (agente temporário é
 * único por tentativa), `metadata.vap_attempt` (se os `<Parameter>` do
 * `<Stream>` chegarem) e CallSid em `carrier_call_log`/`metadata`; exatamente um candidato ⇒ `MATCHED`; nenhum ⇒
 * `UNRESOLVED`; mais de um ⇒ `AMBIGUOUS`. O token do relatório é conferência
 * cruzada (`TOKEN_DISAGREES` se apontar outra tentativa).
 */
import { credentialState, sameHash } from './credentials.mjs';

export function createAttemptRegistry({ clock = () => Date.now() } = {}) {
  const attempts = new Map();
  const find = (predicate) => [...attempts.values()].filter(predicate);

  function register(entry) {
    if (attempts.has(entry.attemptId)) throw new Error('tentativa já registrada');
    const attempt = { ...entry, sessionId: null, quarantined: false, revokedAt: null };
    attempts.set(entry.attemptId, attempt);
    return attempt;
  }

  function update(attemptId, fields) {
    const attempt = attempts.get(attemptId);
    if (!attempt) return null;
    for (const key of ['agentId', 'callSid']) if (fields[key]) attempt[key] = fields[key];
    return attempt;
  }

  function revoke(attemptId) {
    const attempt = attempts.get(attemptId);
    if (attempt && !attempt.revokedAt) attempt.revokedAt = new Date(clock()).toISOString();
    return attempt ?? null;
  }

  function byToolCredential(plain) {
    return find((attempt) => sameHash(plain, attempt.toolHash))[0] ?? null;
  }

  /** Admissão de uma chamada de ferramenta. */
  function admitToolCall(plainCredential, sessionId) {
    const attempt = byToolCredential(plainCredential);
    if (!attempt) return { outcome: 'UNKNOWN_CREDENTIAL' };
    const state = credentialState(attempt, clock());
    if (state !== 'VALID') return { outcome: state, attemptId: attempt.attemptId };
    if (attempt.quarantined) return { outcome: 'AMBIGUOUS', attemptId: attempt.attemptId };
    if (typeof sessionId !== 'string' || !sessionId) {
      return { outcome: 'SESSION_MISSING', attemptId: attempt.attemptId };
    }
    if (attempt.sessionId && attempt.sessionId !== sessionId) {
      return { outcome: 'SESSION_MISMATCH', attemptId: attempt.attemptId };
    }
    const other = find((a) => a.sessionId === sessionId && a.attemptId !== attempt.attemptId);
    if (other.length > 0) {
      for (const a of [attempt, ...other]) a.quarantined = true;
      return { outcome: 'AMBIGUOUS', attemptId: attempt.attemptId };
    }
    attempt.sessionId = sessionId;
    return { outcome: 'ADMITTED', attemptId: attempt.attemptId };
  }

  /** Resolução do relatório pelos campos do PRÓPRIO relatório (+ token como conferência). */
  function resolveReport(report, plainReportToken) {
    const keys = reportKeys(report);
    const candidates = new Set();
    const via = [];
    for (const [key, match] of [
      ['session_id', (a) => keys.sessionId && a.sessionId === keys.sessionId],
      ['agent_id', (a) => keys.agentId && a.agentId === keys.agentId],
      ['metadata.vap_attempt', (a) => keys.metadataAttempt === a.attemptId],
      ['carrier_call_log.CallSid', (a) => keys.callSid !== null && a.callSid === keys.callSid],
    ]) {
      const hits = find(match);
      if (hits.length > 0) via.push(key);
      for (const hit of hits) candidates.add(hit.attemptId);
    }
    const byToken = find((a) => sameHash(plainReportToken, a.reportHash))[0] ?? null;
    const result = resolution(candidates, via, byToken);
    return { ...result, keys };
  }

  return { attempts, register, update, revoke, admitToolCall, resolveReport, byToolCredential };
}

function resolution(candidates, via, byToken) {
  const tokenAttemptId = byToken?.attemptId ?? null;
  if (candidates.size === 0) return { outcome: 'UNRESOLVED', via, tokenAttemptId };
  if (candidates.size > 1) return { outcome: 'AMBIGUOUS', via, tokenAttemptId };
  const [attemptId] = candidates;
  const disagrees = tokenAttemptId !== null && tokenAttemptId !== attemptId;
  return { outcome: disagrees ? 'TOKEN_DISAGREES' : 'MATCHED', attemptId, via, tokenAttemptId };
}

export function reportKeys(report) {
  const metadata = report && typeof report.metadata === 'object' ? report.metadata : {};
  const text = (value) => (typeof value === 'string' && value ? value : null);
  return {
    sessionId: text(report?.session_id),
    agentId: text(report?.agent_id),
    callId: text(report?.call_id),
    metadataAttempt: text(metadata?.vap_attempt),
    callSid: findCallSid(report?.carrier_call_log) ?? findCallSid(metadata),
    metadataKeys: Object.keys(metadata ?? {}).sort(),
  };
}

const CALL_SID = /^CA[0-9a-f]{32}$/;

/** Primeiro valor com forma de CallSid da Twilio (nomes de campo do fornecedor não documentados). */
function findCallSid(value, depth = 0) {
  if (typeof value === 'string') return CALL_SID.test(value) ? value : null;
  if (depth > 6 || typeof value !== 'object' || value === null) return null;
  for (const inner of Object.values(value)) {
    const found = findCallSid(inner, depth + 1);
    if (found) return found;
  }
  return null;
}
