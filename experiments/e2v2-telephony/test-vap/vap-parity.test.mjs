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

test('B2-1 (AUD-12/AGY-17, requisito da E4): fala além da profundidade 8 torna o histórico incompleto', () => {
  let hidden = 'Não me ligue mais';
  for (let i = 0; i < 9; i += 1) hidden = { n: hidden };
  const body = report([{ role: 'user', content: 'Oi', extra: hidden }], []);
  const out = analyze(body);
  // Antes da B2-1 (lacuna caracterizada): COMPLETE e vapMatchesRequirement = false.
  assert.equal(out.vap.integrity, 'INCOMPLETE');
  assert.ok(out.vap.issues.includes('STRUCTURE_UNINSPECTED'));
  assert.equal(out.depthRule.conservativeIntegrity, 'INCOMPLETE');
  assert.equal(out.depthRule.vapMatchesRequirement, true);
  // A mesma estrutura dentro do limite é inspecionada (fala encontrada ⇒ perda, também incompleto).
  let shallow = 'Não me ligue mais';
  for (let i = 0; i < 3; i += 1) shallow = { n: shallow };
  const inside = analyze(report([{ role: 'user', content: 'Oi', extra: shallow }], []));
  assert.equal(inside.vap.integrity, 'INCOMPLETE');
  assert.ok(inside.vap.issues.includes('SPEECH_UNREADABLE'));
  assert.ok(!inside.vap.issues.includes('STRUCTURE_UNINSPECTED'));
});

/** L1 Qualitec (Camila): coleta ANTES dos horários; depois do pedido, só o encerramento. */
function qualitec({ answer = 'Sim, pode marcar.', afterBooking = [] } = {}) {
  const option = offer.options[0];
  const lead = {
    name: 'Roberto Lima',
    company: 'Gases Sul Indústria Ltda',
    role: 'Gerente de Manutenção',
    phone: '11955550123',
    email: 'roberto.lima@gasessul.exemplo.com.br',
    productsOfInterest: 'manômetros, calibração',
    need: 'Trocar manômetros da linha de oxigênio',
  };
  const booking = { listRevision: 1, option: 1, leadConfirmation: answer };
  return report(
    [
      {
        role: 'assistant',
        content:
          'Olá, aqui é a Camila, assistente virtual da Qualitec Instrumentos de Medição. Você tem um minutinho para conversarmos?',
      },
      { role: 'user', content: 'Tenho, pode falar.' },
      {
        role: 'assistant',
        content: 'Que bom! Hoje vocês usam instrumentação de pressão ou temperatura na planta?',
      },
      {
        role: 'user',
        content:
          'Usamos bastante manômetro na linha de oxigênio e precisamos calibrar os transmissores.',
      },
      { role: 'assistant', content: 'Entendi. Qual é o seu nome e o seu cargo?' },
      { role: 'user', content: 'Roberto Lima, sou gerente de manutenção da Gases Sul.' },
      {
        role: 'assistant',
        content: 'Obrigada, Roberto. Qual telefone e e-mail o consultor pode usar?',
      },
      {
        role: 'user',
        content:
          'Onze, nove cinco cinco cinco cinco, zero um dois três. E-mail roberto ponto lima arroba gasessul ponto exemplo ponto com ponto br.',
      },
      call('c0', 'vap_record_lead_data', lead),
      result('c0', 'vap_record_lead_data', { result: 'RECORDED' }),
      {
        role: 'assistant',
        content: 'Perfeito. Posso agendar uma conversa com um consultor comercial?',
      },
      { role: 'user', content: 'Pode sim.' },
      call('c1', 'vap_find_slots', {}),
      result('c1', 'vap_find_slots', offer),
      { role: 'assistant', content: offer.speech },
      { role: 'user', content: 'A primeira.' },
      { role: 'assistant', content: option.confirmationQuestion },
      { role: 'user', content: answer },
      call('c2', 'vap_request_booking', booking),
      result('c2', 'vap_request_booking', { status: 'PENDING_CONFIRMATION' }),
      {
        role: 'assistant',
        content: 'Anotei o seu pedido. A confirmação da reunião será enviada depois desta ligação.',
      },
      ...afterBooking,
    ],
    [
      ['vap_record_lead_data', lead],
      ['vap_find_slots', {}],
      ['vap_request_booking', booking],
    ],
  );
}
const qualitecIntent = { attempt: { intent: { listRevision: 1, option: 1, startsAt: starts[0] } } };

test('L1 Qualitec: coleta antes dos horários + pergunta canônica + aceite natural ⇒ ACEITO', () => {
  const out = analyze(qualitec(), qualitecIntent);
  assert.equal(out.vap.integrity, 'COMPLETE');
  assert.equal(out.vap.ordering, 'TIMELINE');
  assert.equal(out.vap.entries['TOOL_CALL:e2v2.record_lead_data'], 1);
  assert.deepEqual(out.vap.evaluation.booking, {
    decision: 'ACCEPTED',
    reason: 'LEAD_AFFIRMED_READBACK',
  });
  assert.equal(out.vap.evaluation.optOut, 'NONE');
});

test('ACHADO: despedida do lead depois do pedido ("Obrigado.") hoje leva a REVISÃO', () => {
  // Classificador atual: "Obrigado.", "Até logo." etc. = AMBIGUOUS ⇒ contradição após o pedido.
  // Lado seguro (nunca reserva indevida); decisão de produto registrada para o Bloco 2.
  for (const courtesy of ['Obrigado.', 'Obrigado, até mais.', 'Até logo.']) {
    const afterBooking = [{ role: 'user', content: courtesy }];
    const out = analyze(qualitec({ afterBooking }), qualitecIntent);
    assert.deepEqual(
      out.vap.evaluation.booking,
      { decision: 'REVIEW', reason: 'LEAD_REPLY_AFTER_REQUEST' },
      courtesy,
    );
  }
  // Mitigação da L1: a agente se despede na mesma fala do pedido anotado e o operador desliga sem responder.
  const closing = [
    { role: 'assistant', content: 'Obrigada pelo seu tempo, Roberto. Tenha um ótimo dia!' },
  ];
  assert.equal(
    analyze(qualitec({ afterBooking: closing }), qualitecIntent).vap.evaluation.booking.decision,
    'ACCEPTED',
  );
});

test('L1 Qualitec: nova pergunta depois do pedido (ex.: outro horário) ⇒ REVISÃO, nunca reserva', () => {
  const afterBooking = [
    { role: 'assistant', content: 'Quer que eu veja também um horário à tarde?' },
    { role: 'user', content: 'Pode ser a segunda opção então.' },
  ];
  const out = analyze(qualitec({ afterBooking }), qualitecIntent);
  assert.deepEqual(out.vap.evaluation.booking, {
    decision: 'REVIEW',
    reason: 'LEAD_REPLY_AFTER_REQUEST',
  });
});
