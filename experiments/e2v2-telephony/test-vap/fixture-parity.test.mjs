/**
 * E2-V2 / B2-0 — a fixture anonimizada reproduz os resultados ESTRUTURAIS do
 * analisador da VAP (sem alterá-lo). Executar da raiz com o carregador TS
 * (`npm run test:vap`). Só dados sintéticos e a amostra já anonimizada da E2-V.
 */
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import * as contracts from '../../../packages/contracts/src/scheduling/post-call-evaluation.ts';
import * as integrations from '../../../packages/integrations/src/millis/index.ts';
import { ALLOWED_STRINGS, KNOWN_TOOLS, createAnonymizer } from '../src/anonymizer.mjs';
import { checkFixture } from '../src/fixture-verdict.mjs';
import { analyzeWithVap } from '../src/vap-analysis.mjs';
import { syntheticReport } from '../test/anonymizer-synthetic.mjs';
import { REPO_ROOT, explain, runNode } from '../test/subprocess.mjs';

const SAMPLE = new URL(
  '../../../docs/research/e2v/E2V_SESSION_REPORT_SAMPLE.anonymized.json',
  import.meta.url,
);
// `fileURLToPath` (em test/subprocess.mjs): `URL.pathname` quebrava no Windows ("/D:/...", ENOENT).
const ROOT = REPO_ROOT;
const HARNESS = 'experiments/e2v2-telephony';
const LOADER = './packages/database/src/test-support/typescript-source-loader.mjs';
const deps = { integrations, contracts, allowed: ALLOWED_STRINGS, knownTools: KNOWN_TOOLS };
const fixtureOf = (report) => JSON.stringify(createAnonymizer().anonymize(report));
const issuesOf = (text) =>
  analyzeWithVap({ raw: text, summary: null, integrations, contracts, receivedAt: new Date(0) }).vap
    .issues;

test('mismatch sintético (metadados extras e tipo diferente) é reproduzido na fixture', () => {
  const rawText = JSON.stringify(syntheticReport({ withMismatch: true }));
  const fixtureText = fixtureOf(JSON.parse(rawText));
  assert.ok(issuesOf(rawText).includes('FUNCTION_CALLS_MISMATCH'));
  assert.ok(issuesOf(fixtureText).includes('FUNCTION_CALLS_MISMATCH'));
  const verdict = checkFixture({ rawText, fixtureText, ...deps });
  assert.equal(verdict.status, 'APROVADA', JSON.stringify(verdict));
  assert.equal(verdict.resumoDaFixture.ordering, 'UNKNOWN');
});

test('relatório sem divergência continua sem mismatch depois da anonimização', () => {
  const rawText = JSON.stringify(syntheticReport({ withMismatch: false }));
  const fixtureText = fixtureOf(JSON.parse(rawText));
  assert.equal(issuesOf(rawText).includes('FUNCTION_CALLS_MISMATCH'), false);
  assert.equal(issuesOf(fixtureText).includes('FUNCTION_CALLS_MISMATCH'), false);
  assert.equal(checkFixture({ rawText, fixtureText, ...deps }).status, 'APROVADA');
});

test('amostra real anonimizada da E2-V: estrutura idêntica pela VAP', () => {
  const rawText = readFileSync(SAMPLE, 'utf8');
  const verdict = checkFixture({ rawText, fixtureText: fixtureOf(JSON.parse(rawText)), ...deps });
  assert.equal(verdict.estrutura, 'IGUAL');
  assert.equal(verdict.argumentos, 'IGUAL');
  assert.equal(verdict.status, 'APROVADA', JSON.stringify(verdict));
});

test('fixture adulterada é REPROVADA (igualdade quebrada, vazamento, texto fora da lista)', () => {
  const raw = syntheticReport({ withMismatch: true });
  const rawText = JSON.stringify(raw);
  const base = JSON.parse(fixtureOf(raw));
  const broken = structuredClone(base);
  broken.function_calls[0].params.leadConfirmation = 'txt-999';
  const brokenVerdict = checkFixture({ rawText, fixtureText: JSON.stringify(broken), ...deps });
  assert.equal(brokenVerdict.status, 'REPROVADA');
  assert.notEqual(brokenVerdict.argumentos, 'IGUAL');
  const leaked = structuredClone(base);
  leaked.chat[1].content = 'Sou Roberto Lima, e-mail roberto.lima@gasessul.exemplo.com.br';
  const leakVerdict = checkFixture({ rawText, fixtureText: JSON.stringify(leaked), ...deps });
  assert.equal(leakVerdict.status, 'REPROVADA');
  assert.ok(leakVerdict.vazamentos.quantidade > 0);
  assert.ok(leakVerdict.padroesSensiveis.quantidade > 0);
  assert.ok(leakVerdict.foraDaListaPermitida.quantidade > 0);
  assert.equal(
    JSON.stringify(leakVerdict).includes('Roberto'),
    false,
    'o veredito não imprime valores',
  );
});

test('falha fechada: chave desconhecida no nível superior ⇒ REPROVADA (estrutura não garantida)', () => {
  const raw = syntheticReport({ withMismatch: true });
  raw.phone_number = 5511955550123;
  const rawText = JSON.stringify(raw);
  const verdict = checkFixture({ rawText, fixtureText: fixtureOf(raw), ...deps });
  assert.equal(verdict.status, 'REPROVADA');
  assert.notEqual(verdict.estrutura, 'IGUAL');
  assert.equal(
    JSON.stringify(verdict).includes('phone_number'),
    false,
    'chave real não é impressa',
  );
});

test('ponta a ponta: quarentena → verificação pela VAP → promoção só se APROVADA', () => {
  const dir = mkdtempSync(join(tmpdir(), 'e2v2-e2e-'));
  const raw = join(dir, 'raw', 'report-1.json');
  mkdirSync(join(dir, 'raw'));
  writeFileSync(raw, JSON.stringify(syntheticReport({ withMismatch: true })));
  const q = join(dir, 'fixtures', 'quarentena', 'L2.json');
  const final = join(dir, 'fixtures', 'L2.json');
  const node = (args) => runNode(args, { cwd: ROOT });
  const loader = ['--experimental-transform-types', '--no-warnings', '--import', LOADER];
  const gen = node([`${HARNESS}/tools/anonymize-report.mjs`, raw, q]);
  assert.equal(gen.status, 0, explain('anonimização L2', gen));
  const ok = node([...loader, `${HARNESS}/tools/fixture-check.mjs`, raw, q, '--promover', final]);
  assert.equal(ok.status, 0, explain('verificação e promoção L2', ok));
  assert.equal(existsSync(final) && !existsSync(q), true, explain('promoção L2', ok));

  const leakedRaw = join(dir, 'raw', 'report-2.json');
  const report = syntheticReport({ withMismatch: true });
  writeFileSync(leakedRaw, JSON.stringify(report));
  const q2 = join(dir, 'fixtures', 'quarentena', 'L3.json');
  const gen2 = node([`${HARNESS}/tools/anonymize-report.mjs`, leakedRaw, q2]);
  assert.equal(gen2.status, 0, explain('anonimização L3', gen2));
  const tampered = JSON.parse(readFileSync(q2, 'utf8'));
  tampered.chat[1].content = report.chat[1].content;
  writeFileSync(q2, JSON.stringify(tampered));
  const bad = node([
    ...loader,
    `${HARNESS}/tools/fixture-check.mjs`,
    leakedRaw,
    q2,
    '--promover',
    join(dir, 'fixtures', 'L3.json'),
  ]);
  assert.equal(bad.status, 1, explain('verificação L3 adulterada (esperado 1)', bad));
  assert.equal(
    existsSync(join(dir, 'fixtures', 'L3.json')) || existsSync(q2),
    false,
    explain('L3 adulterada não promovida', bad),
  );
  assert.equal(readdirSync(join(dir, 'fixtures', 'reprovadas')).length, 1);
  assert.equal(`${bad.stdout}${bad.stderr}`.includes('Roberto'), false, 'veredito sem valores');
});

test('revisão 3: CLI sem --promover lê os dois argumentos e não move nada', () => {
  const dir = mkdtempSync(join(tmpdir(), 'e2v2-cli-'));
  const raw = join(dir, 'bruto.json');
  writeFileSync(raw, JSON.stringify(syntheticReport({ withMismatch: true })));
  const fixture = join(dir, 'fixture.json');
  writeFileSync(fixture, fixtureOf(JSON.parse(readFileSync(raw, 'utf8'))));
  const loader = ['--experimental-transform-types', '--no-warnings', '--import', LOADER];
  const run = runNode([...loader, `${HARNESS}/tools/fixture-check.mjs`, raw, fixture], {
    cwd: ROOT,
  });
  assert.equal(run.status, 0, explain('fixture-check sem --promover', run));
  assert.equal(JSON.parse(run.stdout).status, 'APROVADA');
  assert.equal(existsSync(fixture), true);
  const missing = runNode([...loader, `${HARNESS}/tools/fixture-check.mjs`, raw], { cwd: ROOT });
  assert.equal(
    missing.status,
    2,
    explain('fixture-check sem a fixture (esperado uso = 2)', missing),
  );
});

test('revisão 3: caso reproduzido — fixture antiga (valores sensíveis mantidos) é REPROVADA', () => {
  const raw = {
    agent_config: {
      headers: { authorization: '123', password: 417, secret: '!?$%&*!', token: 'assistant' },
    },
    chat: [],
  };
  const fixture = createAnonymizer().anonymize(raw);
  const deps2 = { ...deps };
  const ok = checkFixture({
    rawText: JSON.stringify(raw),
    fixtureText: JSON.stringify(fixture),
    ...deps2,
  });
  assert.equal(ok.status, 'APROVADA', JSON.stringify(ok));
  const headerKey = Object.keys(fixture.agent_config)[0];
  const old = structuredClone(fixture);
  Object.keys(old.agent_config[headerKey]).forEach((k, i) => {
    old.agent_config[headerKey][k] = ['123', 417, '!?$%&*!', 'assistant'][i];
  });
  const verdict = checkFixture({
    rawText: JSON.stringify(raw),
    fixtureText: JSON.stringify(old),
    ...deps2,
  });
  assert.equal(verdict.status, 'REPROVADA');
  assert.equal(verdict.vazamentos.quantidade, 4);
});
