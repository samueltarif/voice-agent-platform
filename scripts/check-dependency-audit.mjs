/**
 * AUD-02 (DEC-082): varredura de dependências com exceções justificadas.
 * Falha quando o `pnpm audit` aponta advisory fora de
 * `scripts/dependency-audit-exceptions.json` ou com prazo de revisão vencido.
 * Não altera dependências; só lê o resultado do audit.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/** @typedef {{ id: string, module: string, scope: string, justification: string, reviewBy: string }} AuditException */
/** @typedef {{ github_advisory_id: string, module_name: string, severity: string, title: string }} Advisory */

const EXCEPTIONS_FILE = new URL('./dependency-audit-exceptions.json', import.meta.url);

/** @returns {AuditException[]} */
function loadExceptions() {
  return JSON.parse(readFileSync(EXCEPTIONS_FILE, 'utf8')).exceptions;
}

/** @returns {Advisory[]} */
function runAudit() {
  const pnpm = process.env['npm_execpath'];
  // O mesmo pnpm que executa o script (12.5.1 via corepack), nunca outro do PATH.
  if (!pnpm) {
    console.error('[dependency-audit] Execute via "pnpm check:dependencies".');
    process.exit(2);
  }
  const [file, args] = /\.[cm]?js$/.test(pnpm)
    ? [process.execPath, [pnpm, 'audit', '--json']]
    : [pnpm, ['audit', '--json']];
  const result = spawnSync(file, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (!result.stdout) {
    console.error('[dependency-audit] pnpm audit não produziu resultado.');
    process.exit(2);
  }
  const report = JSON.parse(result.stdout);
  return Object.values(report.advisories ?? {});
}

/**
 * @param {Advisory[]} advisories
 * @param {AuditException[]} exceptions
 * @param {string} today
 */
export function evaluateAudit(advisories, exceptions, today) {
  const key = (/** @type {string} */ id, /** @type {string} */ mod) => `${id}|${mod}`;
  const byKey = new Map(exceptions.map((e) => [key(e.id, e.module), e]));
  const blocking = [];
  const expired = [];
  const seen = new Set();
  for (const advisory of advisories) {
    const k = key(advisory.github_advisory_id, advisory.module_name);
    seen.add(k);
    const exception = byKey.get(k);
    if (!exception) blocking.push(advisory);
    else if (exception.reviewBy < today) expired.push(exception);
  }
  const stale = exceptions.filter((e) => !seen.has(key(e.id, e.module)));
  return { blocking, expired, stale };
}

function main() {
  const today = new Date().toISOString().slice(0, 10);
  const { blocking, expired, stale } = evaluateAudit(runAudit(), loadExceptions(), today);
  for (const a of blocking) {
    console.error(
      `[dependency-audit] ${a.severity} ${a.module_name} ${a.github_advisory_id}: ${a.title}`,
    );
  }
  for (const e of expired) {
    console.error(`[dependency-audit] exceção vencida em ${e.reviewBy}: ${e.module} ${e.id}`);
  }
  for (const e of stale) {
    console.warn(
      `[dependency-audit] exceção sem advisory correspondente (remover): ${e.module} ${e.id}`,
    );
  }
  if (blocking.length > 0 || expired.length > 0) process.exit(1);
  console.log('[dependency-audit] OK: nenhum advisory fora das exceções justificadas.');
}

if (import.meta.url === `file://${process.argv[1]}`) main();
