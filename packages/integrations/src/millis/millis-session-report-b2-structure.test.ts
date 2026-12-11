/**
 * B2-0/B2-1 — matriz sintética: integridade, ordem e divergências
 * `chat` × `function_calls` (AUD-12, AGY-17). Nenhum dado real.
 */
import { describe, expect, it } from 'vitest';
import { canonicalJson, compareArguments } from './millis-session-report-consistency.js';
import {
  adapt,
  agent,
  BOOKING_ARGS,
  BOOKING_TOOL,
  executed,
  lead,
  LIST_TOOL,
  nested,
  report,
  SYNTHETIC_SESSION,
  toolCall,
  toolResult,
} from './millis-session-report-test-kit.js';

const LIST_ARGS = { day: '2026-12-04' };
const summary = (body: unknown) => {
  const out = adapt(body)!;
  return {
    ordering: out.event.report.ordering,
    integrity: out.event.report.integrity,
    issues: out.issues,
    divergences: out.functionCallDivergences,
  };
};
/** Duas chamadas fechadas no chat; `function_calls` parametrizável. */
const twoCalls = (functionCalls: unknown[]) =>
  report(
    [
      agent('Vou ver os horários.'),
      toolCall({ id: 'a', name: LIST_TOOL, args: LIST_ARGS }),
      toolResult('a', LIST_TOOL),
      lead('Pode ser a segunda opção.'),
      toolCall({ id: 'b', name: BOOKING_TOOL, args: BOOKING_ARGS }),
      toolResult('b', BOOKING_TOOL),
    ],
    functionCalls,
  );
const CONSISTENT = [executed(LIST_TOOL, LIST_ARGS), executed(BOOKING_TOOL, BOOKING_ARGS)];

describe('B2-1 — relatório completo e divergências classificadas', () => {
  it('completo, sem divergência ⇒ TIMELINE e COMPLETE, sem categorias', () => {
    expect(summary(twoCalls(CONSISTENT))).toEqual({
      ordering: 'TIMELINE',
      integrity: 'COMPLETE',
      issues: [],
      divergences: [],
    });
  });

  it('metadado comprovadamente irrelevante: session_id injetado igual à sessão não diverge', () => {
    expect(summary(twoCalls(CONSISTENT)).issues).toEqual([]);
    const other = [executed(LIST_TOOL, LIST_ARGS, 'outra-sessao'), CONSISTENT[1]];
    expect(summary(twoCalls(other)).issues).toEqual(['FUNCTION_CALL_SESSION_MISMATCH']);
  });

  it('equivalência demonstrável: ordem das chaves, espaços e escapes no JSON do chat', () => {
    const body = twoCalls(CONSISTENT);
    const chat = body.chat as Array<Record<string, unknown>>;
    chat[4] = toolCall({
      id: 'b',
      name: BOOKING_TOOL,
      rawArguments: '{ "option": 2,\n "leadConfirmation": "confirm\\u0061do", "listRevision": 1 }',
    });
    expect(summary(body)).toMatchObject({ ordering: 'TIMELINE', divergences: [] });
  });

  it('argumentos realmente diferentes ⇒ ARG_VALUE_DIFFERS; tipo diferente nunca é equivalente', () => {
    const value = [CONSISTENT[0], executed(BOOKING_TOOL, { ...BOOKING_ARGS, option: 3 })];
    expect(summary(twoCalls(value))).toMatchObject({
      ordering: 'UNKNOWN',
      issues: ['FUNCTION_CALLS_MISMATCH'],
      divergences: ['ARG_VALUE_DIFFERS'],
    });
    const type = [CONSISTENT[0], executed(BOOKING_TOOL, { ...BOOKING_ARGS, option: '2' })];
    expect(summary(twoCalls(type)).divergences).toEqual(['ARG_TYPE_DIFFERS']);
  });

  it('hipótese include_metadata: chave extra nos params continua divergência (não normalizada)', () => {
    const extra = [CONSISTENT[0], executed(BOOKING_TOOL, { ...BOOKING_ARGS, metadata: {} })];
    expect(summary(twoCalls(extra))).toMatchObject({
      ordering: 'UNKNOWN',
      integrity: 'COMPLETE',
      divergences: ['EXTRA_PARAMS'],
    });
    const { leadConfirmation: _omit, ...missing } = BOOKING_ARGS;
    const less = [CONSISTENT[0], executed(BOOKING_TOOL, missing)];
    expect(summary(twoCalls(less)).divergences).toEqual(['MISSING_PARAMS']);
  });

  it('chamadas duplicadas ⇒ COUNT_DIFFERS e DUPLICATE_CALL', () => {
    const dup = [...CONSISTENT, executed(BOOKING_TOOL, BOOKING_ARGS)];
    expect(summary(twoCalls(dup)).divergences).toEqual(['COUNT_DIFFERS', 'DUPLICATE_CALL']);
  });

  it('mesmas chamadas fora de ordem ⇒ ORDER_DIFFERS (ordem nunca presumida)', () => {
    const swapped = [CONSISTENT[1], CONSISTENT[0]];
    expect(summary(twoCalls(swapped))).toMatchObject({
      ordering: 'UNKNOWN',
      divergences: ['ORDER_DIFFERS'],
    });
  });

  it('nome diferente ⇒ NAME_DIFFERS; ausência da lista ⇒ FUNCTION_CALLS_ABSENT', () => {
    const renamed = [executed('scheduling_other', LIST_ARGS), CONSISTENT[1]];
    expect(summary(twoCalls(renamed)).divergences).toEqual(['NAME_DIFFERS']);
    expect(summary(twoCalls(undefined as never)).issues).toEqual(['FUNCTION_CALLS_ABSENT']);
  });

  it('chamada sem resultado no histórico ⇒ TOOL_CALL_UNCLOSED e ordem UNKNOWN', () => {
    const body = report(
      [lead('Pode ser.'), toolCall({ id: 'b', name: BOOKING_TOOL, args: BOOKING_ARGS })],
      [executed(BOOKING_TOOL, BOOKING_ARGS)],
    );
    expect(summary(body)).toMatchObject({
      ordering: 'UNKNOWN',
      integrity: 'COMPLETE',
      issues: ['TOOL_CALL_UNCLOSED'],
    });
  });
});

describe('B2-1 — AUD-12/AGY-17: estrutura não inspecionada e campos conhecidos', () => {
  it('conteúdo relevante além da profundidade 8 ⇒ INCOMPLETE (STRUCTURE_UNINSPECTED)', () => {
    const body = report([lead('Oi', { extra: nested('Não me ligue mais', 9) })], []);
    expect(summary(body)).toMatchObject({
      integrity: 'INCOMPLETE',
      issues: ['STRUCTURE_UNINSPECTED'],
    });
  });

  it('volume acima do teto de nós também é não inspecionado (sem processamento descontrolado)', () => {
    const wide = Array.from({ length: 2_100 }, () => ({ k: [1] }));
    expect(summary(report([lead('Oi', { extra: wide })], [])).issues).toContain(
      'STRUCTURE_UNINSPECTED',
    );
  });

  it('histórico truncado continua INCOMPLETE', () => {
    expect(summary(report([lead('x'.repeat(4_001))], [])).integrity).toBe('INCOMPLETE');
  });

  it('campos estruturais conhecidos e não textuais não geram falso positivo', () => {
    const body = report(
      [
        agent('Bom dia.', { id: 'msg-01', type: 'message', name: 'agente' }),
        lead('Bom dia.', {
          tool_call_id: 'call_123abc',
          extra: { latency: 120, ok: true, n: null },
        }),
        agent('Até logo.', { extra: nested(42, 6) }),
      ],
      [],
    );
    const out = adapt(body)!;
    expect(out.event.report.integrity).toBe('COMPLETE');
    expect(out.unknownFields).toEqual({ topLevel: 0, messages: 2 });
  });

  it('campo desconhecido não é descartado em silêncio: contado no diagnóstico', () => {
    const out = adapt(report([lead('Oi')], [], { transcricao_extra: 'x', outro: 1 }))!;
    expect(out.unknownFields.topLevel).toBe(2);
  });

  it('chamada SEM fechamento não some: o pedido continua no histórico como TOOL_CALL', () => {
    const body = report([toolCall({ id: 'b', name: BOOKING_TOOL, args: BOOKING_ARGS })], []);
    const entries = adapt(body)!.event.report.entries;
    expect(entries).toEqual([
      { kind: 'TOOL_CALL', toolName: 'scheduling.request_booking', arguments: BOOKING_ARGS },
    ]);
  });
});

describe('B2-1 — entradas inválidas, truncadas ou profundas são tratadas com segurança', () => {
  it('JSON inválido, truncado ou sem sessão ⇒ quarentena (null), sem exceção', () => {
    for (const bad of ['{', '{"chat":[', 'null', JSON.stringify({ chat: [] })]) {
      expect(adapt(bad)).toBeNull();
    }
  });

  it('corpo profundo demais para o JSON.parse ⇒ quarentena, sem estouro de pilha', () => {
    const deep = `{"session_id":"s","chat":[${'['.repeat(200_000)}${']'.repeat(200_000)}]}`;
    expect(() => adapt(deep)).not.toThrow();
  });

  it('argumentos profundos ou grandes demais ⇒ TOOL_ARGUMENTS_INVALID e INCOMPLETE', () => {
    const deepArgs = JSON.stringify(nested(1, 17));
    const big = JSON.stringify({ x: 'a'.repeat(70_000) });
    for (const rawArguments of [deepArgs, big, '[1,2]', 'não-json']) {
      const body = report([toolCall({ id: 'a', name: LIST_TOOL, rawArguments })], undefined);
      expect(summary(body)).toMatchObject({ integrity: 'INCOMPLETE' });
      expect(summary(body).issues).toContain('TOOL_ARGUMENTS_INVALID');
    }
  });

  it('params profundos demais ⇒ FUNCTION_CALLS_INVALID (não comparados)', () => {
    const body = twoCalls([executed(LIST_TOOL, { x: nested(1, 17) }), CONSISTENT[1]]);
    expect(summary(body).issues).toEqual(['FUNCTION_CALLS_INVALID']);
  });

  it('forma canônica iterativa e limitada: nunca igual por omissão', () => {
    expect(canonicalJson({ b: [1, { c: null }], a: 'x' })).toBe('{"a":"x","b":[1,{"c":null}]}');
    expect(canonicalJson(nested(1, 40))).toBeNull();
    expect(canonicalJson({ x: 'a'.repeat(300_000) })).toBeNull();
    expect(compareArguments({ x: nested(1, 40) }, { x: nested(1, 40) })).toEqual([
      'ARGS_UNCOMPARABLE',
    ]);
    expect(compareArguments(null, {})).toEqual(['ARGS_UNCOMPARABLE']);
  });

  it('sessão sintética usada nos relatórios é a esperada (sanidade do kit)', () => {
    expect(adapt(report([lead('Oi')], []))!.event.providerCallReference).toBe(SYNTHETIC_SESSION);
  });
});
