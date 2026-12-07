/**
 * E2-V2 — paridade com o CÓDIGO DA VAP (sem alterá-lo). Executar da raiz:
 *   node --experimental-transform-types --no-warnings \
 *     --import ./packages/database/src/test-support/typescript-source-loader.mjs \
 *     --test experiments/e2v2-telephony/test-vap/vap-parity.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as speech from '../../../packages/contracts/src/scheduling/scheduling-speech.ts';
import * as contracts from '../../../packages/contracts/src/scheduling/post-call-evaluation.ts';
import * as integrations from '../../../packages/integrations/src/millis/index.ts';
import { fictitiousSlots, offeredList, renderSlotLabel } from '../src/slots.mjs';
import { analyzeWithVap } from '../src/vap-analysis.mjs';

const SAMPLE = new URL(
  '../../../docs/research/e2v/E2V_SESSION_REPORT_SAMPLE.anonymized.json',
  import.meta.url,
);
const starts = fictitiousSlots(new Date('2026-12-08T12:00:00Z'));
const offer = offeredList(starts);
const analyze = (body, summary = null) =>
  analyzeWithVap({
    raw: JSON.stringify(body),
    summary,
    integrations,
    contracts,
    receivedAt: new Date(),
  });

function call(id, name, args) {
  return {
    role: 'assistant',
    content: '',
    tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
  };
}
function result(id, name, value) {
  return { role: 'tool', name, tool_call_id: id, content: JSON.stringify(value) };
}
function report(chat, functionCalls) {
  return {
    session_id: 'sessao-l1',
    agent_id: 'agente-temporario',
    call_status: 'user-ended',
    duration: 120,
    chat,
    function_calls: functionCalls.map(([name, params]) => ({
      name,
      params: { ...params, session_id: 'sessao-l1' },
      result: '{}',
    })),
  };
}

/** Roteiro da L1: o agente fala a pergunta canônica; o operador responde naturalmente. */
function l1(answer) {
  const option = offer.options[1];
  const booking = { listRevision: 1, option: 2, leadConfirmation: answer };
  return report(
    [
      { role: 'assistant', content: 'Olá! Posso te oferecer um horário de reunião?' },
      { role: 'user', content: 'Pode sim.' },
      call('c1', 'vap_find_slots', {}),
      result('c1', 'vap_find_slots', offer),
      { role: 'assistant', content: offer.speech },
      { role: 'user', content: 'A segunda opção.' },
      { role: 'assistant', content: option.confirmationQuestion },
      { role: 'user', content: answer },
      call('c2', 'vap_request_booking', booking),
      result('c2', 'vap_request_booking', { status: 'PENDING_CONFIRMATION' }),
      { role: 'assistant', content: 'Anotei o seu pedido.' },
    ],
    [
      ['vap_find_slots', {}],
      ['vap_request_booking', booking],
    ],
  );
}
const intentSummary = { attempt: { intent: { listRevision: 1, option: 2, startsAt: starts[1] } } };

test('falas do harness idênticas às da VAP', () => {
  for (const startsAt of starts) {
    const label = speech.renderSlotLabel(startsAt, 'America/Sao_Paulo');
    assert.equal(renderSlotLabel(startsAt), label);
    const harnessOption = offer.options.find((o) => o.label === label);
    assert.equal(harnessOption.confirmationQuestion, speech.renderReadbackSpeech(label));
  }
  assert.equal(offer.speech, speech.renderOfferListSpeech(offer.options.map((o) => o.label)));
});

test('amostra real da E2-V passa pelo adaptador da VAP: completa e em ordem', () => {
  const out = analyzeWithVap({
    raw: readFileSync(SAMPLE, 'utf8'),
    summary: null,
    integrations,
    contracts,
    receivedAt: new Date(),
  });
  assert.equal(out.vap.integrity, 'COMPLETE');
  assert.equal(out.vap.ordering, 'TIMELINE');
  assert.equal(out.depthRule.vapMatchesRequirement, true);
});

test('L1: pergunta canônica dita pelo agente + resposta natural do operador', () => {
  const decisions = {};
  for (const answer of [
    'Sim.',
    'Pode marcar.',
    'Sim, pode marcar.',
    'Pode sim, perfeito.',
    'Uhum, fechado.',
  ]) {
    const out = analyze(l1(answer), intentSummary);
    assert.equal(out.vap.integrity, 'COMPLETE', answer);
    assert.ok(['ACCEPTED', 'REVIEW'].includes(out.vap.evaluation.booking.decision), answer);
    decisions[answer] = out.vap.evaluation.booking.decision;
  }
  assert.equal(decisions['Sim.'], 'ACCEPTED');
  console.log('L1 — decisão da VAP por resposta natural:', JSON.stringify(decisions));
});

test('L1: agente parafraseia a pergunta ⇒ revisão, nunca reserva', () => {
  const body = l1('Sim.');
  body.chat[6] = { role: 'assistant', content: 'Então fica para terça às 15h30, pode ser?' };
  assert.equal(analyze(body, intentSummary).vap.evaluation.booking.decision, 'REVIEW');
});

test('opt-out explícito comprovado é preservado mesmo com histórico incompleto', () => {
  const body = report(
    [
      { role: 'assistant', content: 'Posso te oferecer um horário?' },
      { role: 'user', content: 'Não quero mais receber ligações.' },
      { role: 'assistant', content: 'x'.repeat(4001) },
    ],
    [],
  );
  const out = analyze(body, { attempt: { optOut: { at: 't' } } });
  assert.equal(out.vap.integrity, 'INCOMPLETE');
  assert.equal(out.vap.evaluation.optOut, 'REQUESTED');
  assert.deepEqual(out.optOutPreserved, {
    toolRecorded: true,
    vapEvidence: 'REQUESTED',
    preserved: true,
    despiteIncomplete: true,
  });
});

test('lacuna atual (requisito da E4): fala além da profundidade 8 não torna o histórico incompleto', () => {
  let hidden = 'Não me ligue mais';
  for (let i = 0; i < 9; i += 1) hidden = { n: hidden };
  const body = report([{ role: 'user', content: 'Oi', extra: hidden }], []);
  const out = analyze(body);
  assert.equal(out.vap.integrity, 'COMPLETE');
  assert.equal(out.depthRule.conservativeIntegrity, 'INCOMPLETE');
  assert.equal(out.depthRule.vapMatchesRequirement, false);
});
