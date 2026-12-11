/**
 * B2-1 — matriz sintética das garantias comerciais (DEC-077, #184): o
 * adaptador corrigido nunca confirma reunião, opt-out ou desinteresse sem as
 * evidências exigidas. Nenhum dado real.
 */
import { describe, expect, it } from 'vitest';
import { evaluatePostCallReport } from '@voice-agent/contracts';
import {
  adapt,
  agent,
  BOOKING_ARGS,
  BOOKING_TOOL,
  bookingReport,
  executed,
  INTENT,
  lead,
  nested,
  report,
  toolCall,
  toolResult,
} from './millis-session-report-test-kit.js';

const evaluate = (body: unknown, intent: typeof INTENT | null = INTENT) => {
  const out = adapt(body)!;
  return { out, evaluation: evaluatePostCallReport(out.event.report, intent) };
};

describe('B2-1 — encerramento é registro, nunca resultado comercial', () => {
  it.each([
    ['user-ended', 'LEAD_HANGUP'],
    ['timeout', 'TIMEOUT_UNSPECIFIED'],
    ['desconhecido', 'UNKNOWN'],
  ])('%s ⇒ %s, com a MESMA avaliação comercial', (status, reason) => {
    const body = {
      ...report([agent('Posso ajudar?'), lead('Agora não posso falar.')], []),
      call_status: status,
    };
    const { out, evaluation } = evaluate(body, null);
    expect(out.event.report.endReason).toBe(reason);
    expect(evaluation).toEqual({
      interlocution: true,
      complete: true,
      optOut: 'NONE',
      booking: { decision: 'NONE', reason: 'NO_PENDING_INTENT' },
    });
  });

  it('user-ended no meio de um agendamento não é recusa nem opt-out', () => {
    const body = { ...bookingReport('Sim, pode marcar.'), call_status: 'user-ended' };
    const { evaluation } = evaluate(body);
    expect(evaluation.optOut).toBe('NONE');
    expect(evaluation.booking.decision).toBe('ACCEPTED');
  });
});

describe('B2-1 — agendamento: a VAP continua a autoridade determinística', () => {
  it('evidência válida (leitura canônica + afirmação do lead + pedido coerente) ⇒ ACCEPTED', () => {
    expect(evaluate(bookingReport('Sim, pode marcar.')).evaluation.booking).toEqual({
      decision: 'ACCEPTED',
      reason: 'LEAD_AFFIRMED_READBACK',
    });
  });

  it('evidência insuficiente (sem resposta do lead) ⇒ REVIEW', () => {
    expect(evaluate(bookingReport(null)).evaluation.booking.decision).toBe('REVIEW');
  });

  it('contradição depois do pedido ⇒ REVIEW; negação ⇒ REJECTED, nunca ACCEPTED', () => {
    const contradicted = bookingReport('Sim, pode marcar.', {
      afterRequest: [lead('Espera, melhor outro horário.')],
    });
    expect(evaluate(contradicted).evaluation.booking.decision).toBe('REVIEW');
    expect(evaluate(bookingReport('Não, obrigado.')).evaluation.booking.decision).toBe('REJECTED');
  });

  it('a mesma evidência válida com histórico incompleto ou ordem duvidosa ⇒ REVIEW', () => {
    const incomplete = bookingReport('Sim, pode marcar.');
    (incomplete.chat as Array<Record<string, unknown>>)[1] = lead('Sim, pode marcar.', {
      extra: nested('fala oculta', 9),
    });
    expect(evaluate(incomplete).evaluation.booking).toEqual({
      decision: 'REVIEW',
      reason: 'HISTORY_INCOMPLETE',
    });
    // Hipótese include_metadata: chave extra nos params ⇒ ordem UNKNOWN ⇒ revisão (não aceite).
    const extra = bookingReport('Sim, pode marcar.', { params: { ...BOOKING_ARGS, metadata: {} } });
    expect(evaluate(extra).evaluation.booking).toEqual({
      decision: 'REVIEW',
      reason: 'ORDERING_UNKNOWN',
    });
  });

  it('pedido sem resultado no histórico (sem fechamento) ⇒ REVIEW, nunca reserva', () => {
    const body = report(
      [...(bookingReport('Sim, pode marcar.').chat as Array<Record<string, unknown>>).slice(0, 3)],
      [executed(BOOKING_TOOL, BOOKING_ARGS)],
    );
    expect(evaluate(body).evaluation.booking).toEqual({
      decision: 'REVIEW',
      reason: 'ORDERING_UNKNOWN',
    });
  });
});

describe('B2-1 — opt-out preservado quando explícito; revisão quando ambíguo', () => {
  const optOutChat = (extra: Record<string, unknown> = {}) => [
    agent('Posso te oferecer um horário?'),
    lead('Não quero mais receber ligações.', extra),
  ];

  it('opt-out explícito em histórico completo ⇒ REQUESTED; pedido de agendamento é recusado', () => {
    const { out, evaluation } = evaluate(report(optOutChat(), []));
    expect(out.event.report.integrity).toBe('COMPLETE');
    expect(evaluation.optOut).toBe('REQUESTED');
    expect(evaluation.booking).toEqual({ decision: 'REJECTED', reason: 'OPT_OUT_REQUESTED' });
  });

  it('opt-out explícito com estrutura não inspecionada ao lado ⇒ INCOMPLETE e opt-out PRESERVADO', () => {
    const body = report(
      [...optOutChat(), agent('Entendido.', { extra: nested('qualquer', 12) })],
      [],
    );
    const { out, evaluation } = evaluate(body);
    expect(out.event.report.integrity).toBe('INCOMPLETE');
    expect(out.issues).toContain('STRUCTURE_UNINSPECTED');
    expect(evaluation.optOut).toBe('REQUESTED');
  });

  it('opt-out explícito com divergência de ferramentas (ordem UNKNOWN) continua REQUESTED', () => {
    const body = report(
      [
        ...optOutChat(),
        toolCall({ id: 'x', name: BOOKING_TOOL, args: BOOKING_ARGS }),
        toolResult('x', BOOKING_TOOL),
      ],
      [executed(BOOKING_TOOL, { ...BOOKING_ARGS, option: 3 })],
    );
    const { out, evaluation } = evaluate(body);
    expect(out.event.report.ordering).toBe('UNKNOWN');
    expect(evaluation.optOut).toBe('REQUESTED');
  });

  it('opt-out ambíguo ⇒ MENTIONED e agendamento em revisão (barreira mantida)', () => {
    // Frase condicional já classificada como menção pelo critério atual (sem antecipar a B2-5).
    const body = bookingReport('Sim, pode marcar.', {
      afterRequest: [lead('Se eu mudar de ideia, vou pedir para tirar meu número.')],
    });
    const { evaluation } = evaluate(body);
    expect(evaluation.optOut).toBe('MENTIONED');
    expect(evaluation.booking).toEqual({ decision: 'REVIEW', reason: 'OPT_OUT_MENTION_UNCLEAR' });
  });

  it('fala de opt-out cortada no limite nunca vira pedido definitivo', () => {
    const cut = `Não quero mais receber ligações. ${'x'.repeat(4_000)}`;
    const { out, evaluation } = evaluate(report([agent('Oi'), lead(cut)], []));
    expect(out.event.report.integrity).toBe('INCOMPLETE');
    expect(evaluation.optOut).not.toBe('REQUESTED');
  });
});

describe('B2-0 — regressões dos comportamentos observados no laboratório (estrutura sintética)', () => {
  it('L1 (sem ferramentas, user-ended) ⇒ TIMELINE, COMPLETE, LEAD_HANGUP', () => {
    const out = adapt(report([agent('Olá!'), lead('Oi.'), agent('Posso falar?')], []))!;
    expect(out.event.report).toMatchObject({
      ordering: 'TIMELINE',
      integrity: 'COMPLETE',
      endReason: 'LEAD_HANGUP',
    });
    expect(out.endStatusEvidence).toBe('OBSERVED');
  });

  it('L3 (timeout) ⇒ TIMEOUT_UNSPECIFIED, nunca inatividade', () => {
    const out = adapt({ ...report([agent('Ainda está aí?')], []), call_status: 'timeout' })!;
    expect(out.event.report.endReason).toBe('TIMEOUT_UNSPECIFIED');
  });

  it('L2/L3/L5 (contagens iguais, divergência de argumentos) ⇒ COMPLETE, UNKNOWN, categoria registrada', () => {
    const body = bookingReport('Sim, pode marcar.', { params: { ...BOOKING_ARGS, option: '2' } });
    const out = adapt(body)!;
    expect(out.event.report).toMatchObject({ integrity: 'COMPLETE', ordering: 'UNKNOWN' });
    expect(out.issues).toEqual(['FUNCTION_CALLS_MISMATCH']);
    expect(out.functionCallDivergences.length).toBeGreaterThan(0);
  });
});
