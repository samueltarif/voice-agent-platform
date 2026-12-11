/**
 * AUD-02 (DEC-082): varredura de dependências com exceções justificadas.
 *
 * Saída:
 * - 0: auditoria válida, sem advisory fora das exceções;
 * - 1: advisory novo, ou exceção vencida;
 * - 2: falha OPERACIONAL (subprocesso, registry, timeout, JSON inválido,
 *   `report.error`, formato fora do contrato). Nunca vira "sem vulnerabilidades".
 *
 * Contrato do `pnpm audit --json`: código 0 sem advisories, código 1 com
 * advisories. Qualquer outra combinação é falha operacional.
 * Não altera dependências; só lê o resultado.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** @typedef {{ id: string, module: string, scope: string, justification: string, reviewBy: string }} AuditException */
/** @typedef {{ github_advisory_id: string, module_name: string, severity: string, title: string }} Advisory */
/** @typedef {{ status: number | null, stdout: string, error?: Error | undefined, signal?: string | null }} AuditProcessResult */
/** @typedef {{ kind: 'OK', advisories: Advisory[] } | { kind: 'FAILURE', reason: string }} AuditParseResult */

export const EXIT_OK = 0;
export const EXIT_VULNERABLE = 1;
export const EXIT_OPERATIONAL_FAILURE = 2;
export const AUDIT_TIMEOUT_MS = 180_000;

const EXCEPTIONS_FILE = new URL('./dependency-audit-exceptions.json', import.meta.url);
const REVIEW_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** @param {unknown} value */
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/** @param {unknown} advisory @returns {advisory is Advisory} */
function isAdvisory(advisory) {
  return (
    isObject(advisory) &&
    typeof advisory.github_advisory_id === 'string' &&
    advisory.github_advisory_id.length > 0 &&
    typeof advisory.module_name === 'string' &&
    advisory.module_name.length > 0
  );
}

/** @param {unknown} report @returns {string | null} motivo da recusa */
function contractViolation(report) {
  if (!isObject(report)) return 'resposta não é um objeto JSON';
  if ('error' in report && report.error) return 'pnpm audit devolveu report.error';
  if (!isObject(report.advisories)) return 'campo advisories ausente ou inválido';
  if (!isObject(report.metadata) || !isObject(report.metadata.vulnerabilities)) {
    return 'campo metadata.vulnerabilities ausente ou inválido';
  }
  if (!Object.values(report.advisories).every(isAdvisory)) return 'advisory fora do formato';
  return null;
}

/**
 * Valida o resultado do subprocesso contra o contrato do `pnpm audit --json`.
 * @param {AuditProcessResult} result
 * @returns {AuditParseResult}
 */
export function parseAuditResult(result) {
  if (result.error) return { kind: 'FAILURE', reason: `subprocesso: ${result.error.message}` };
  if (result.signal)
    return { kind: 'FAILURE', reason: `subprocesso encerrado por ${result.signal}` };
  if (result.status !== 0 && result.status !== 1) {
    return { kind: 'FAILURE', reason: `código de saída inesperado ${String(result.status)}` };
  }
  let report;
  try {
    report = JSON.parse(result.stdout);
  } catch {
    return { kind: 'FAILURE', reason: 'saída não é JSON válido' };
  }
  const violation = contractViolation(report);
  if (violation) return { kind: 'FAILURE', reason: violation };
  const advisories = /** @type {Advisory[]} */ (Object.values(report.advisories));
  if ((result.status === 0) !== (advisories.length === 0)) {
    return { kind: 'FAILURE', reason: 'código de saída incompatível com os advisories' };
  }
  return { kind: 'OK', advisories };
}

/**
 * @param {Advisory[]} advisories
 * @param {AuditException[]} exceptions
 * @param {string} today AAAA-MM-DD
 */
export function evaluateAudit(advisories, exceptions, today) {
  const key = (/** @type {string} */ id, /** @type {string} */ mod) => `${id}|${mod}`;
  const byKey = new Map(exceptions.map((e) => [key(e.id, e.module), e]));
  /** @type {Advisory[]} */ const blocking = [];
  /** @type {AuditException[]} */ const expired = [];
  const seen = new Set();
  for (const advisory of advisories) {
    const k = key(advisory.github_advisory_id, advisory.module_name);
    seen.add(k);
    const exception = byKey.get(k);
    if (!exception) blocking.push(advisory);
    else if (!REVIEW_DATE.test(exception.reviewBy) || exception.reviewBy < today) {
      expired.push(exception);
    }
  }
  const stale = exceptions.filter((e) => !seen.has(key(e.id, e.module)));
  return { blocking, expired, stale };
}

/**
 * Comparação portável entre o módulo atual e o script chamado (Windows e POSIX).
 * @param {string} moduleUrl `import.meta.url`
 * @param {string | undefined} argv1 `process.argv[1]`
 * @param {NodeJS.Platform} platform
 */
export function isEntrypoint(moduleUrl, argv1, platform = process.platform) {
  if (!argv1) return false;
  const windows = platform === 'win32';
  const pathApi = windows ? path.win32 : path.posix;
  const modulePath = pathApi.resolve(fileURLToPath(moduleUrl, { windows }));
  const invokedPath = pathApi.resolve(argv1);
  return windows
    ? modulePath.toLowerCase() === invokedPath.toLowerCase()
    : modulePath === invokedPath;
}

/**
 * Executa o MESMO pnpm que chamou o script (12.5.1 via corepack).
 * @param {typeof spawnSync} spawn
 * @param {NodeJS.ProcessEnv} env
 * @returns {AuditProcessResult}
 */
export function runAudit(spawn = spawnSync, env = process.env) {
  const pnpm = env['npm_execpath'];
  if (!pnpm) return { status: null, stdout: '', error: new Error('npm_execpath ausente') };
  const [file, args] = /\.[cm]?js$/.test(pnpm)
    ? [process.execPath, [pnpm, 'audit', '--json']]
    : [pnpm, ['audit', '--json']];
  const result = spawn(file, args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: AUDIT_TIMEOUT_MS,
    shell: false,
  });
  return {
    status: result.status,
    stdout: typeof result.stdout === 'string' ? result.stdout : '',
    error: result.error,
    signal: result.signal,
  };
}

/** @param {{ parsed: AuditParseResult, exceptions: AuditException[], today: string, log?: Pick<Console, 'error' | 'warn' | 'log'> }} input */
export function decideExitCode({ parsed, exceptions, today, log = console }) {
  if (parsed.kind === 'FAILURE') {
    log.error(`[dependency-audit] FALHA OPERACIONAL (não é aprovação): ${parsed.reason}`);
    return EXIT_OPERATIONAL_FAILURE;
  }
  const { blocking, expired, stale } = evaluateAudit(parsed.advisories, exceptions, today);
  for (const a of blocking) {
    log.error(
      `[dependency-audit] ${a.severity} ${a.module_name} ${a.github_advisory_id}: ${a.title}`,
    );
  }
  for (const e of expired) {
    log.error(`[dependency-audit] exceção vencida ou sem prazo válido: ${e.module} ${e.id}`);
  }
  for (const e of stale) {
    log.warn(
      `[dependency-audit] exceção sem advisory correspondente (remover): ${e.module} ${e.id}`,
    );
  }
  if (blocking.length > 0 || expired.length > 0) return EXIT_VULNERABLE;
  log.log('[dependency-audit] OK: nenhum advisory fora das exceções justificadas.');
  return EXIT_OK;
}

function main() {
  /** @type {AuditException[]} */
  const exceptions = JSON.parse(readFileSync(EXCEPTIONS_FILE, 'utf8')).exceptions;
  const today = new Date().toISOString().slice(0, 10);
  process.exitCode = decideExitCode({ parsed: parseAuditResult(runAudit()), exceptions, today });
}

if (isEntrypoint(import.meta.url, process.argv[1])) main();
