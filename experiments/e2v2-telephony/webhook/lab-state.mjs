/**
 * E2-V2 — estado do laboratório: registro de tentativas (correlação e
 * credenciais), evidências por tentativa e gravação em `runs/<tentativa>/`.
 * - `summary.json`: evidência REDIGIDA (pode ir para o repositório depois de
 *   revisada e anonimizada);
 * - `raw/`: corpos brutos dos relatórios, SÓ locais (`.gitignore`), usados
 *   na análise offline pelo código da VAP; contêm o eco do `agent_config`.
 * Segredos em texto ficam só na memória do processo, para redação por valor.
 */
import { assertAttemptId } from '../src/local-paths.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createAttemptRegistry } from '../src/correlation.mjs';
import { redact } from '../src/redaction.mjs';
import { createRequestLog } from './request-log.mjs';

/** Hashes das credenciais nunca saem do laboratório (nem na evidência redigida). */
const HASH_KEYS = new Set(['toolHash', 'reportHash', 'statusHash']);

export function createLabState({
  runsDir,
  staticSecrets = [],
  clock = () => Date.now(),
  publicBaseUrl = 'https://lab.invalid/',
  twilioAuthToken = null,
  slowReplyMs = 35_000,
  logFile = null,
}) {
  const registry = createAttemptRegistry({ clock });
  const evidence = new Map();
  const scrub = new Set(staticSecrets);

  function register(input) {
    assertAttemptId(input.attemptId);
    const attempt = registry.register({
      attemptId: input.attemptId,
      experimentId: input.experimentId,
      toolHash: input.toolHash,
      reportHash: input.reportHash,
      statusHash: input.statusHash,
      expiresAt: input.expiresAt,
      toolScenario: input.toolScenario,
      reportReplies: input.reportReplies,
      registeredAt: new Date(clock()).toISOString(),
      counters: { findSlots: 0, requestBooking: 0, optOut: 0, leadData: 0 },
      leadData: null,
      optOut: null,
      intent: null,
    });
    for (const secret of input.redact ?? []) if (secret?.length >= 8) scrub.add(secret);
    evidence.set(attempt.attemptId, {
      toolCalls: [],
      rejectedToolCalls: [],
      reports: [],
      rejectedReports: [],
      extraPrompts: [],
      twilioEvents: [],
    });
    persist(attempt.attemptId);
    return attempt;
  }

  const redactValue = (value) => redact(value, [...scrub]);

  function add(attemptId, kind, entry) {
    const bucket = attemptId ? evidence.get(attemptId) : null;
    const safe = redactValue({ at: new Date(clock()).toISOString(), ...entry });
    if (bucket) {
      bucket[kind].push(safe);
      persist(attemptId);
    }
    return safe;
  }

  function summary(attemptId) {
    const attempt = registry.attempts.get(attemptId);
    if (!attempt) return null;
    const visible = Object.fromEntries(
      Object.entries(attempt).filter(([key]) => !HASH_KEYS.has(key)),
    );
    return redactValue({ attempt: visible, evidence: evidence.get(attemptId) });
  }

  function persist(attemptId) {
    if (!runsDir) return;
    assertAttemptId(attemptId);
    const dir = join(runsDir, attemptId);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'summary.json'), `${JSON.stringify(summary(attemptId), null, 2)}\n`);
  }

  function saveRaw(attemptId, name, rawBody) {
    if (!runsDir || !attemptId) return null;
    assertAttemptId(attemptId);
    if (!/^(report-\d{1,3}|lead-data)\.json$/.test(name))
      throw new Error('nome de arquivo bruto inválido');
    const dir = join(runsDir, attemptId, 'raw');
    mkdirSync(dir, { recursive: true });
    const file = join(dir, name);
    writeFileSync(file, rawBody);
    return file;
  }

  const requestLog = createRequestLog({ secrets: staticSecrets, file: logFile });
  const log = (kind, data) => requestLog.write(kind, redactValue(data));
  const evidenceOf = (attemptId) => evidence.get(attemptId);

  return {
    registry,
    register,
    add,
    summary,
    persist,
    saveRaw,
    redactValue,
    log,
    evidenceOf,
    publicBaseUrl,
    twilioAuthToken,
    slowReplyMs,
  };
}
