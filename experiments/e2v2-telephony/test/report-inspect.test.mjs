import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ADAPTER_DEPTH_LIMIT, inspectReport } from '../src/report-inspect.mjs';
import {
  fictitiousSlots,
  offeredList,
  renderReadbackSpeech,
  renderSlotLabel,
} from '../src/slots.mjs';

const SAMPLE = new URL(
  '../../../docs/research/e2v/E2V_SESSION_REPORT_SAMPLE.anonymized.json',
  import.meta.url,
);

function nested(depth, leaf) {
  let value = leaf;
  for (let i = 0; i < depth; i += 1) value = { n: value };
  return value;
}

test('amostra real da E2-V: estrutura, profundidade e nenhum nó fora da inspeção', () => {
  const info = inspectReport(readFileSync(SAMPLE, 'utf8'));
  assert.equal(info.parsed, true);
  assert.equal(info.callStatus, 'timeout');
  assert.deepEqual(info.uninspectedPaths, []);
  assert.deepEqual(info.unknownTopLevelKeys, []);
  assert.equal(info.conservativeIntegrity, 'AS_ADAPTER');
  assert.ok(info.maxDepth < ADAPTER_DEPTH_LIMIT);
});

test('estrutura além da profundidade 8 em campo não estrutural ⇒ INCOMPLETO (requisito da E4)', () => {
  const deep = {
    session_id: 's',
    chat: [{ role: 'user', content: 'Oi', extra: nested(9, 'fala escondida') }],
  };
  const info = inspectReport(JSON.stringify(deep));
  assert.ok(info.uninspectedPaths.length > 0);
  assert.equal(info.conservativeIntegrity, 'INCOMPLETE');
  const shallow = {
    session_id: 's',
    chat: [{ role: 'user', content: 'Oi', extra: nested(6, 'texto') }],
  };
  const shallowInfo = inspectReport(JSON.stringify(shallow));
  assert.deepEqual(shallowInfo.uninspectedPaths, []);
  assert.deepEqual(shallowInfo.textualPaths, ['chat[0].extra.n.n.n.n.n.n']);
});

test('corpo inválido e duplicidade por digest', () => {
  assert.equal(inspectReport('{').parsed, false);
  assert.equal(inspectReport('{"a":1}').digest, inspectReport('{"a":1}').digest);
});

test('falas no formato da VAP (exemplo documentado em scheduling-speech.ts)', () => {
  assert.equal(
    renderSlotLabel('2026-11-30T09:00:00-03:00'),
    'segunda-feira, 30 de novembro de 2026, às 09:00, fuso America/Sao_Paulo (GMT-03:00)',
  );
  const list = offeredList(fictitiousSlots(new Date('2026-12-08T12:00:00Z')));
  assert.equal(list.options.length, 3);
  assert.equal(list.options[0].confirmationQuestion, renderReadbackSpeech(list.options[0].label));
  for (const starts of fictitiousSlots(new Date('2026-12-11T12:00:00Z'))) {
    assert.ok(![0, 6].includes(new Date(starts).getUTCDay()));
  }
});
