/**
 * B2-0 — ferramenta de diagnóstico estrutural das fixtures (somente leitura,
 * só estrutura). Executar da raiz com o carregador TS (`npm run test:vap`).
 * Só dados sintéticos: o relatório adversarial com segredos plantados passa
 * pelo anonimizador real e vira fixture numa pasta temporária.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import * as integrations from '../../../packages/integrations/src/millis/index.ts';
import { createAnonymizer } from '../src/anonymizer.mjs';
import { assertSafeOutput, diagnoseFixture } from '../src/fixture-diagnosis.mjs';
import { PLANTED, syntheticReport } from '../test/anonymizer-synthetic.mjs';
import { REPO_ROOT, explain, runNode } from '../test/subprocess.mjs';

const TOOL = 'experiments/e2v2-telephony/tools/diagnose-fixtures.mjs';
const LOADER = './packages/database/src/test-support/typescript-source-loader.mjs';
const adapt = (raw) =>
  integrations.adaptMillisSessionReport(
    { provider: 'millis', headers: {}, rawBody: raw, receivedAt: new Date(0) },
    {},
  );
const fixtureOf = (report) => JSON.stringify(createAnonymizer().anonymize(report));
const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const runTool = (runs) =>
  runNode(['--experimental-transform-types', '--no-warnings', '--import', LOADER, TOOL, runs], {
    cwd: REPO_ROOT,
  });

function syntheticRuns() {
  const runs = mkdtempSync(join(tmpdir(), 'e2v2-diag-'));
  const fixtures = join(runs, 'fixtures');
  mkdirSync(join(fixtures, 'quarentena'), { recursive: true });
  writeFileSync(join(fixtures, 'L2.json'), fixtureOf(syntheticReport({ withMismatch: true })));
  writeFileSync(join(fixtures, 'L1.json'), fixtureOf(syntheticReport({ withMismatch: false })));
  // Nunca lidos: quarentena e bruto.
  writeFileSync(join(fixtures, 'quarentena', 'L3.json'), '{"segredo":"NAO-LER"}');
  return { runs, fixtures };
}

test('diagnóstico reproduz as categorias do mismatch sintético sem expor valores', () => {
  const { runs, fixtures } = syntheticRuns();
  try {
    const before = [sha(join(fixtures, 'L1.json')), sha(join(fixtures, 'L2.json'))];
    const run = runTool(runs);
    assert.equal(run.status, 0, explain('diagnose-fixtures', run));
    const { casos } = JSON.parse(run.stdout);
    const byCase = Object.fromEntries(casos.map((c) => [c.caso, c]));
    assert.deepEqual(byCase.L3, { caso: 'L3', json: 'AUSENTE' });
    assert.deepEqual(byCase.L5, { caso: 'L5', json: 'AUSENTE' });
    assert.equal(byCase.L1.conclusao.situacao, 'SEM_DIVERGENCIA_NA_FIXTURE');
    // L2: chave extra (metadata) e tipo diferente (day "1" × 1), comprovados na fixture.
    assert.equal(byCase.L2.conclusao.situacao, 'CATEGORIAS_IDENTIFICADAS_NA_FIXTURE');
    assert.deepEqual(byCase.L2.conclusao.causasNaFixture, ['EXTRA_PARAMS', 'ARG_TYPE_DIFFERS']);
    assert.deepEqual(byCase.L2.pares[0].chavesSoNosParams, ['metadata']);
    assert.equal(byCase.L2.pares[0].sessionIdInjetado, 'IGUAL_A_SESSAO');
    assert.deepEqual(byCase.L2.pares[1].chavesComuns, [
      { chave: 'day', tipoNoChat: 'string', tipoNosParams: 'number', igual: false },
    ]);
    assert.equal(byCase.L2.relacoes.mesmaQuantidade, true);
    assert.equal(byCase.L2.vap.motivoFim, 'LEAD_HANGUP');
    assert.equal(byCase.L2.arquivoInalterado, true);
    // Nenhum valor plantado, substituto do anonimizador ou caminho aparece na saída.
    for (const planted of [...PLANTED.strings, ...PLANTED.numbers.map(String)]) {
      assert.ok(!run.stdout.includes(planted), 'valor plantado na saída');
    }
    assert.doesNotMatch(run.stdout, /(txt|id|redigido|num|chave)-\d/);
    assert.ok(!run.stdout.includes(runs) && !run.stdout.includes('NAO-LER'));
    assert.deepEqual([sha(join(fixtures, 'L1.json')), sha(join(fixtures, 'L2.json'))], before);
  } finally {
    rmSync(runs, { recursive: true, force: true });
  }
});

test('pasta de fixtures por link/junction é recusada sem imprimir caminho', () => {
  const { runs } = syntheticRuns();
  const outside = mkdtempSync(join(tmpdir(), 'e2v2-diag-fora-'));
  const linked = mkdtempSync(join(tmpdir(), 'e2v2-diag-link-'));
  try {
    symlinkSync(join(runs, 'fixtures'), join(linked, 'fixtures'), 'junction');
    const run = runTool(linked);
    assert.equal(run.status, 2, explain('diagnose-fixtures (junction)', run));
    assert.deepEqual(JSON.parse(run.stderr), { motivo: 'RECUSA_DE_CAMINHO', tipo: 'PathRefused' });
    assert.equal(run.stdout, '');
    assert.ok(!run.stderr.includes(linked));
  } finally {
    for (const dir of [runs, outside, linked]) rmSync(dir, { recursive: true, force: true });
  }
});

test('saída é conferida por lista fechada: texto vindo de valor nunca sai', () => {
  assert.throws(() => assertSafeOutput({ caso: 'L1', x: 'Roberto Lima' }), /não permitido/);
  assert.throws(() => assertSafeOutput({ 'chave com espaço': 1 }), /não permitida/);
  assert.doesNotThrow(() => assertSafeOutput({ caso: 'L1', issues: ['FUNCTION_CALLS_MISMATCH'] }));
});

test('JSON inválido e rótulo desconhecido são tratados com segurança', () => {
  assert.deepEqual(diagnoseFixture({ label: 'L1', raw: '{', adapt }), {
    caso: 'L1',
    json: 'INVALIDO',
  });
  assert.throws(() => diagnoseFixture({ label: '../x', raw: '{}', adapt }), /rótulo/);
});

test('chave fora do vocabulário vira marcador genérico (nome não é exposto)', () => {
  const raw = JSON.stringify({
    session_id: 's',
    chat: [
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'a',
            type: 'function',
            function: { name: 'vap_list_slots', arguments: '{"day":"1"}' },
          },
        ],
      },
      { role: 'tool', name: 'vap_list_slots', tool_call_id: 'a', content: '{}' },
    ],
    function_calls: [{ name: 'vap_list_slots', params: { day: '1', campoSecretoDoCliente: 'x' } }],
  });
  const out = diagnoseFixture({ label: 'L5', raw, adapt });
  assert.deepEqual(out.pares[0].chavesSoNosParams, ['<chave-fora-do-vocabulario>']);
  assert.ok(!JSON.stringify(out).includes('campoSecretoDoCliente'));
  assert.equal(out.ferramentasNoChat.semFechamento, 0);
});
