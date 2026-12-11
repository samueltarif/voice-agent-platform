import { describe, expect, it } from 'vitest';
import { evaluateBudgetReservation } from './evaluate-budget-reservation.js';
import { evaluateDialingWindow, type DialingWindowPolicy } from './dialing-window.js';
import { buildNativeAgentSpec } from './native-agent-spec.js';
import { originationEventOf, reconciliationEventOf } from './port-result-events.js';

/** B2-3 — janela de discagem, agente temporário, vínculo da sessão e moedas (Grupo 2). */
const BUSINESS: DialingWindowPolicy = {
  timeZone: 'America/Sao_Paulo',
  startMinute: 9 * 60,
  endMinute: 18 * 60,
  weekdays: [1, 2, 3, 4, 5],
  blockedDates: ['2026-12-25'],
};
// 2026-12-14 é segunda-feira; São Paulo = UTC−3.
const at = (iso: string) => new Date(iso);

describe('dialing window (AUD-03, fail-closed)', () => {
  it('opens only inside the local window, on allowed weekdays and outside blocked dates', () => {
    expect(evaluateDialingWindow(BUSINESS, at('2026-12-14T12:00:00Z')).kind).toBe('OPEN'); // 09:00
    expect(evaluateDialingWindow(BUSINESS, at('2026-12-14T11:59:00Z')).kind).toBe('CLOSED'); // 08:59
    expect(evaluateDialingWindow(BUSINESS, at('2026-12-14T21:00:00Z')).kind).toBe('CLOSED'); // 18:00
    expect(evaluateDialingWindow(BUSINESS, at('2026-12-13T15:00:00Z')).kind).toBe('CLOSED'); // domingo
    expect(evaluateDialingWindow(BUSINESS, at('2026-12-25T15:00:00Z')).kind).toBe('CLOSED'); // feriado
  });

  it('evaluates the destination wall clock, not UTC (02:00 UTC is still the previous evening)', () => {
    // 2026-12-15T02:00Z = segunda 23:00 em São Paulo.
    expect(evaluateDialingWindow(BUSINESS, at('2026-12-15T02:00:00Z')).kind).toBe('CLOSED');
  });

  it('never dials with an absent or invalid policy', () => {
    const now = at('2026-12-14T15:00:00Z');
    expect(evaluateDialingWindow(null, now).kind).toBe('INVALID_POLICY');
    for (const broken of [
      { ...BUSINESS, timeZone: 'Mars/Olympus' },
      { ...BUSINESS, startMinute: 600, endMinute: 600 },
      { ...BUSINESS, weekdays: [] },
      { ...BUSINESS, weekdays: [8] },
      { ...BUSINESS, blockedDates: ['2026-02-30'] },
    ]) {
      expect(evaluateDialingWindow(broken, now).kind).toBe('INVALID_POLICY');
    }
  });
});

const SNAPSHOT = {
  persona: {
    role: 'consultora comercial',
    companyName: 'Empresa Exemplo',
    objective: 'agendar uma conversa técnica',
    tone: 'EMPATHETIC',
    greetingPhrase: 'Olá! Aqui é a assistente virtual da Empresa Exemplo.',
    closingPhrase: 'Obrigada pelo seu tempo.',
    fallbackPhrase: 'Vou confirmar essa informação com a equipe.',
  },
  voice: { languageCode: 'pt-BR' },
  rules: { conversational: ['Uma pergunta por vez.'], deterministic: {} },
  tools: ['scheduling.find_slots', 'scheduling.request_booking', 'lead.record_opt_out'],
};
const deployment = {
  voice: { provider: 'synthetic', voiceId: 'voice-1' },
  maxDurationSeconds: 300,
  maxIdleSeconds: 20,
  toolEndpointBase: 'https://vap.example.test/v1/native/agent-tools',
};
const secrets = {
  toolCredential: 'T'.repeat(43),
  reportEndpointUrl: `https://vap.example.test/v1/native/session-reports?t=${'R'.repeat(43)}`,
};
const ATTEMPT = '7a3e3c3e-1111-4111-8111-111111111111';

describe('temporary agent spec from the published snapshot', () => {
  it('is deterministic, carries only E2 tools and never puts secrets in the prompt', () => {
    const one = buildNativeAgentSpec({
      configuration: SNAPSHOT,
      attemptId: ATTEMPT,
      deployment,
      secrets,
    });
    const two = buildNativeAgentSpec({
      configuration: SNAPSHOT,
      attemptId: ATTEMPT,
      deployment,
      secrets,
    });
    expect(one).toEqual(two);
    if (one.kind !== 'SPEC') throw new Error(one.reason);
    expect(one.spec.name).toBe(`VAP-${ATTEMPT}`);
    expect(one.spec.firstMessage).toBe(SNAPSHOT.persona.greetingPhrase);
    expect(one.spec.tools.map((t) => t.canonicalName)).toEqual(SNAPSHOT.tools);
    expect(one.spec.prompt).toContain('Empresa Exemplo');
    expect(one.spec.prompt).not.toContain('T'.repeat(43));
    expect(one.spec.prompt).not.toContain('R'.repeat(43));
  });

  it('refuses invalid snapshots and tools without a native bridge (fail-closed)', () => {
    const invalid = buildNativeAgentSpec({
      configuration: { prompt: 'x' },
      attemptId: ATTEMPT,
      deployment,
      secrets,
    });
    expect(invalid).toEqual({ kind: 'REFUSED', reason: 'INVALID_SNAPSHOT' });
    const withKnowledge = { ...SNAPSHOT, tools: [...SNAPSHOT.tools, 'knowledge.search'] };
    expect(
      buildNativeAgentSpec({
        configuration: withKnowledge,
        attemptId: ATTEMPT,
        deployment,
        secrets,
      }),
    ).toEqual({ kind: 'REFUSED', reason: 'UNSUPPORTED_TOOLS' });
  });
});

describe('durable session binding through the origination result', () => {
  it('carries the provider reference and the durable session into the FSM event', () => {
    const sessionId = '9b9b9b9b-2222-4222-8222-222222222222';
    expect(
      originationEventOf({ kind: 'ACCEPTED', providerReference: 'CA1', callSessionId: sessionId }),
    ).toEqual({
      type: 'ORIGINATION_ACCEPTED',
      extra: { providerReference: 'CA1', callSessionId: sessionId },
    });
    expect(
      reconciliationEventOf({ kind: 'CONFIRMED_ORIGINATED', callSessionId: sessionId }),
    ).toEqual({
      type: 'RECONCILIATION_CONFIRMED_ORIGINATED',
      extra: { callSessionId: sessionId },
    });
  });
});

describe('budget ledgers in different currencies (AGY-16/18)', () => {
  it('blocks the reservation instead of mixing currencies', () => {
    const base = {
      allocatedBudgetMinorUnits: 10_000,
      reservedAmountMinorUnits: 0,
      spentAmountMinorUnits: 0,
      maxConcurrentCalls: 5,
    };
    const decision = evaluateBudgetReservation({
      globalLedger: { ...base, currency: 'USD' } as never,
      ledger: { ...base, currency: 'BRL', maxDailyAttempts: 10 } as never,
      requestedAmountMinorUnits: 100,
      activeConcurrentCalls: 0,
      todayAttemptsCount: 0,
    });
    expect(decision).toEqual({ allowed: false, reason: 'CURRENCY_MISMATCH' });
  });
});
