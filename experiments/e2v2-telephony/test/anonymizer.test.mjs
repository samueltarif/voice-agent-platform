import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ALLOWED_STRINGS, KNOWN_TOOLS, createAnonymizer } from '../src/anonymizer.mjs';
import {
  argumentSignature,
  diffPaths,
  leakPaths,
  patternFindings,
  unexpectedStrings,
} from '../src/fixture-checks.mjs';
import { PLANTED, syntheticReport } from './anonymizer-synthetic.mjs';
import { explain, runNode } from './subprocess.mjs';

const raw = syntheticReport();
const fixture = createAnonymizer().anonymize(raw);
const text = JSON.stringify(fixture);
const argsOf = (report, i) => JSON.parse(report.chat[4].tool_calls[i].function.arguments);

test('nenhum dado plantado (texto ou número) sobrevive na fixture', () => {
  for (const value of PLANTED.strings) assert.equal(text.includes(value), false, value);
  for (const value of PLANTED.numbers)
    assert.equal(text.includes(String(value)), false, String(value));
  assert.deepEqual(leakPaths(raw, text, ALLOWED_STRINGS), []);
  assert.deepEqual(patternFindings(fixture), []);
  assert.deepEqual(unexpectedStrings(fixture, ALLOWED_STRINGS), []);
});

test('estrutura preservada: chaves, ordem, papéis, listas e silêncio', () => {
  assert.deepEqual(
    Object.keys(fixture),
    Object.keys(raw).map((k) => k),
  );
  assert.deepEqual(
    fixture.chat.map((m) => m.role),
    raw.chat.map((m) => m.role),
  );
  assert.equal(fixture.chat[2].content, '');
  assert.equal(fixture.chat[3].content, '...');
  assert.equal(fixture.chat[7].content.length, 4001);
  assert.equal(fixture.function_calls.length, 2);
  assert.equal(fixture.call_status, 'user-ended');
  assert.equal(fixture.chat[4].tool_calls[0].type, 'function');
});

test('name: só nomes de ferramenta conhecidos são mantidos', () => {
  assert.notEqual(fixture.chat[1].name, 'Roberto Lima');
  assert.notEqual(fixture.agent_config.name, raw.agent_config.name);
  assert.equal(fixture.chat[4].tool_calls[0].function.name, 'vap_request_booking');
  assert.equal(fixture.function_calls[0].name, 'vap_request_booking');
  assert.equal(fixture.chat[5].name, 'vap_request_booking');
  const unknown = fixture.chat[4].tool_calls[1].function.name;
  assert.notEqual(unknown, 'custom_tool');
  assert.equal(
    fixture.function_calls[1].name,
    unknown,
    'mesmo nome desconhecido ⇒ mesmo substituto',
  );
});

test('relações de igualdade e de tipo entre argumentos são preservadas', () => {
  const a = argsOf(fixture, 0);
  const p = fixture.function_calls[0].params;
  assert.equal(a.leadConfirmation, p.leadConfirmation);
  assert.equal(a.phone, p.phone);
  assert.notEqual(a.leadConfirmation, a.phone);
  assert.equal(p.session_id, fixture.session_id);
  assert.deepEqual(Object.keys(p.metadata).length, 1, 'chave extra (include_metadata) mantida');
  assert.equal(typeof argsOf(fixture, 1).day, 'string');
  assert.equal(typeof fixture.function_calls[1].params.day, 'number');
  assert.deepEqual(
    diffPaths(argumentSignature(raw, KNOWN_TOOLS), argumentSignature(fixture, KNOWN_TOOLS)),
    [],
  );
});

test('números: estruturais mantidos, épocas deslocadas em ordem, identificáveis substituídos', () => {
  assert.equal(argsOf(fixture, 0).listRevision, 1);
  assert.equal(argsOf(fixture, 0).option, 1);
  assert.equal(fixture.duration, 127.68);
  assert.equal(fixture.chars_used, 1234);
  assert.deepEqual(fixture['call_metrics/utterance_latency'], [0.81, 1.2]);
  assert.ok(fixture.ts >= 1_893_456_000 && fixture.ts < 1_893_456_001);
  assert.equal(
    Math.round((fixture['call_metrics/call_end_ts'] - fixture.ts) * 100),
    Math.round((raw['call_metrics/call_end_ts'] - raw.ts) * 100),
  );
  const analysis = Object.values(fixture.call_analysis);
  assert.equal(analysis.includes(raw.call_analysis.phone_number), false);
  assert.equal(analysis.includes(raw.call_analysis.reference), false);
  assert.ok(analysis.every((n) => typeof n === 'number' && Number.isInteger(n)));
});

test('subárvores sensíveis e mapas dinâmicos são redigidos', () => {
  const header = Object.entries(fixture.agent_config.tools[0]).find(
    ([, v]) => typeof v === 'object',
  );
  assert.match(header[0], /^(redigido|chave)-\d+$/, 'chave "header" desconhecida é substituída');
  assert.deepEqual(
    Object.entries(header[1])
      .flat()
      .every((t) => /^redigido-\d+$/.test(t)),
    true,
    'nome e valor do cabeçalho substituídos',
  );
  assert.match(Object.values(fixture.recording)[0], /^redigido-\d+$/);
  assert.ok(Object.values(fixture.voip).every((v) => /^redigido-\d+$/.test(v)));
  assert.ok(Object.values(fixture.carrier_call_log).every((v) => /^redigido-\d+$/.test(v)));
  assert.deepEqual(
    Object.keys(fixture.metadata).every((k) => /^(chave|redigido)-\d+$/.test(k)),
    true,
  );
});

test('determinístico; o verificador acusa vazamento e padrões plantados', () => {
  assert.deepEqual(createAnonymizer().anonymize(raw), fixture);
  const tampered = structuredClone(fixture);
  tampered.chat[0].content = 'contato: roberto.lima@gasessul.exemplo.com.br';
  tampered.chat[1].content = `ligar ${'1'.repeat(11)} ou https://x.example.com e CA${'7'.repeat(32)}`;
  assert.ok(unexpectedStrings(tampered, ALLOWED_STRINGS).includes('$.chat[0].content'));
  const kinds = new Set(patternFindings(tampered).map((f) => f.kind));
  for (const kind of ['EMAIL', 'DIGITOS_LONGOS', 'URL', 'CALL_SID'])
    assert.ok(kinds.has(kind), kind);
  const partial = structuredClone(fixture);
  partial.chat[0].content = 'Roberto';
  partial.function_calls[0].result = JSON.stringify({ nome: 'Lima' });
  assert.deepEqual(unexpectedStrings(partial, ALLOWED_STRINGS).sort(), [
    '$.chat[0].content',
    '$.function_calls[0].result<json>.<?>',
    '$.function_calls[0].result<json>.<?><chave>',
  ]);
  const leaked = structuredClone(fixture);
  leaked.chat[0].content = 'Roberto Lima';
  assert.ok(leakPaths(raw, JSON.stringify(leaked), ALLOWED_STRINGS).length > 0);
  const altered = structuredClone(fixture);
  altered.function_calls[0].params.leadConfirmation = 'outro';
  assert.ok(
    diffPaths(argumentSignature(raw, KNOWN_TOOLS), argumentSignature(altered, KNOWN_TOOLS)).length >
      0,
  );
});

test('CLI só grava na quarentena, fora de raw, e nunca sobrescreve', () => {
  const dir = mkdtempSync(join(tmpdir(), 'e2v2-anon-'));
  const input = join(dir, 'raw', 'report-1.json');
  mkdirSync(join(dir, 'raw'));
  writeFileSync(input, JSON.stringify(raw));
  const run = (out) => runNode(['tools/anonymize-report.mjs', input, out]);
  const expectStatus = (out, status, label) => {
    const result = run(out);
    assert.equal(result.status, status, explain(label, result));
    return result;
  };
  expectStatus(join(dir, 'saida.json'), 2, 'saída fora de fixtures');
  expectStatus(join(dir, 'fixtures', 'L2.json'), 2, 'fora da quarentena');
  expectStatus(join(dir, 'raw', 'fixtures', 'quarentena', 'x.json'), 2, 'dentro de raw');
  const ok = expectStatus(join(dir, 'fixtures', 'quarentena', 'L2.json'), 0, 'quarentena válida');
  assert.equal(ok.stdout.includes('Roberto'), false);
  expectStatus(join(dir, 'fixtures', 'quarentena', 'L2.json'), 2, 'não sobrescreve');
});
