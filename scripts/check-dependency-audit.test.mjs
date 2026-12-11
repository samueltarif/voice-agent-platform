// Testes do verificador de dependências (AUD-02; P1 da revisão da #188).
// Executados por `pnpm test:scripts` (node --test), dentro do `pnpm check`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  EXIT_OK,
  EXIT_OPERATIONAL_FAILURE,
  EXIT_VULNERABLE,
  decideExitCode,
  isEntrypoint,
  parseAuditResult,
  runAudit,
} from './check-dependency-audit.mjs';

const TODAY = '2026-12-10';
const silent = { error() {}, warn() {}, log() {} };
const advisory = (id, mod) => ({
  github_advisory_id: id,
  module_name: mod,
  severity: 'high',
  title: 't',
});
const report = (advisories) =>
  JSON.stringify({
    advisories: Object.fromEntries(advisories.map((a, i) => [String(i + 1), a])),
    metadata: { vulnerabilities: { low: 0, moderate: 0, high: advisories.length, critical: 0 } },
  });
const exception = (id, mod, reviewBy = '2027-03-31') => ({
  id,
  module: mod,
  scope: 'dev-tooling',
  justification: 'j',
  reviewBy,
});
const decide = (processResult, exceptions = []) =>
  decideExitCode({
    parsed: parseAuditResult(processResult),
    exceptions,
    today: TODAY,
    log: silent,
  });

test('auditoria limpa (código 0, sem advisories) → aprovado', () => {
  assert.equal(decide({ status: 0, stdout: report([]) }), EXIT_OK);
});

test('vulnerabilidade nova (código 1, sem exceção) → reprovado', () => {
  assert.equal(decide({ status: 1, stdout: report([advisory('GHSA-1', 'a')]) }), EXIT_VULNERABLE);
});

test('exceção válida cobre o advisory → aprovado', () => {
  const result = { status: 1, stdout: report([advisory('GHSA-1', 'a')]) };
  assert.equal(decide(result, [exception('GHSA-1', 'a')]), EXIT_OK);
});

test('exceção vencida, ou com prazo inválido → reprovado', () => {
  const result = { status: 1, stdout: report([advisory('GHSA-1', 'a')]) };
  assert.equal(decide(result, [exception('GHSA-1', 'a', '2026-12-09')]), EXIT_VULNERABLE);
  assert.equal(decide(result, [exception('GHSA-1', 'a', 'sem-prazo')]), EXIT_VULNERABLE);
});

test('exceção só vale para o mesmo par advisory + módulo', () => {
  const result = { status: 1, stdout: report([advisory('GHSA-1', 'b')]) };
  assert.equal(decide(result, [exception('GHSA-1', 'a')]), EXIT_VULNERABLE);
});

test('falhas do subprocesso e do registry nunca viram aprovação', () => {
  const cases = [
    { status: null, stdout: '', error: new Error('spawn ENOENT') },
    { status: null, stdout: '', error: Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }) },
    { status: null, stdout: '', signal: 'SIGTERM' },
    { status: 1, stdout: '' },
    { status: 1, stdout: JSON.stringify({ error: { code: 'ERR_PNPM_AUDIT_BAD_RESPONSE' } }) },
    { status: 2, stdout: report([]) },
  ];
  for (const result of cases) assert.equal(decide(result), EXIT_OPERATIONAL_FAILURE);
});

test('resposta inválida ou fora do contrato → falha operacional', () => {
  const cases = [
    { status: 0, stdout: 'não-json' },
    { status: 0, stdout: '[]' },
    { status: 0, stdout: JSON.stringify({ metadata: { vulnerabilities: {} } }) },
    { status: 0, stdout: JSON.stringify({ advisories: {}, metadata: {} }) },
    { status: 0, stdout: JSON.stringify({ advisories: [], metadata: { vulnerabilities: {} } }) },
    { status: 1, stdout: report([{ module_name: 'a' }]) },
    // código incompatível com o conteúdo
    { status: 1, stdout: report([]) },
    { status: 0, stdout: report([advisory('GHSA-1', 'a')]) },
  ];
  for (const result of cases) {
    assert.equal(
      decide(result, [exception('GHSA-1', 'a')]),
      EXIT_OPERATIONAL_FAILURE,
      result.stdout,
    );
  }
});

test('runAudit sem npm_execpath falha, e repassa erro e timeout do subprocesso', () => {
  assert.ok(runAudit(spawnSync, {}).error);
  let options;
  const fake = (_file, _args, opts) => {
    options = opts;
    return { status: null, stdout: null, error: new Error('ETIMEDOUT'), signal: 'SIGTERM' };
  };
  const result = runAudit(/** @type {never} */ (fake), { npm_execpath: '/x/pnpm.cjs' });
  assert.equal(result.stdout, '');
  assert.ok(result.error);
  assert.ok(options.timeout > 0);
  assert.equal(options.shell, false);
});

test('entrypoint: Linux e Windows (letra de unidade, barras e caixa)', () => {
  assert.equal(isEntrypoint('file:///repo/scripts/a.mjs', '/repo/scripts/a.mjs', 'linux'), true);
  assert.equal(isEntrypoint('file:///repo/scripts/a.mjs', '/repo/scripts/b.mjs', 'linux'), false);
  assert.equal(
    isEntrypoint('file:///D:/vap-e2v2/scripts/a.mjs', 'D:\\vap-e2v2\\scripts\\a.mjs', 'win32'),
    true,
  );
  assert.equal(
    isEntrypoint('file:///d:/VAP-E2V2/scripts/a.mjs', 'D:\\vap-e2v2\\scripts\\a.mjs', 'win32'),
    true,
  );
  assert.equal(
    isEntrypoint('file:///D:/vap-e2v2/scripts/a.mjs', 'D:\\vap-e2v2\\scripts\\b.mjs', 'win32'),
    false,
  );
  assert.equal(isEntrypoint('file:///repo/a.mjs', undefined, 'linux'), false);
});

test('entrypoint real: o módulo importado não executa a auditoria; chamado direto, executa', () => {
  const script = fileURLToPath(new URL('./check-dependency-audit.mjs', import.meta.url));
  assert.equal(isEntrypoint(pathToFileURL(script).href, script), true);
  // Chamado sem npm_execpath: executa main() e falha operacionalmente (código 2), nunca 0.
  const env = { ...process.env };
  delete env['npm_execpath'];
  const run = spawnSync(process.execPath, [script], { encoding: 'utf8', env });
  assert.equal(run.status, EXIT_OPERATIONAL_FAILURE);
  assert.match(run.stderr, /FALHA OPERACIONAL/);
});
