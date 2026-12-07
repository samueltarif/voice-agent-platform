/**
 * E2-V2 / B2-0 — a fixture anonimizada reproduz os resultados ESTRUTURAIS do
 * analisador da VAP (sem alterá-lo). Executar da raiz com o carregador TS
 * (`npm run test:vap`). Só dados sintéticos e a amostra já anonimizada da E2-V.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as contracts from '../../../packages/contracts/src/scheduling/post-call-evaluation.ts';
import * as integrations from '../../../packages/integrations/src/millis/index.ts';
import { ALLOWED_STRINGS, KNOWN_TOOLS, createAnonymizer } from '../src/anonymizer.mjs';
import { checkFixture } from '../src/fixture-verdict.mjs';
import { analyzeWithVap } from '../src/vap-analysis.mjs';
import { syntheticReport } from '../test/anonymizer-synthetic.mjs';

const SAMPLE = new URL(
  '../../../docs/research/e2v/E2V_SESSION_REPORT_SAMPLE.anonymized.json',
  import.meta.url,
);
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
