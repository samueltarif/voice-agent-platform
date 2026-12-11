/**
 * B2-0 — resultado do diagnóstico das fixtures reais (DEC-084), reproduzido só
 * com dados SINTÉTICOS: `metadata` exclusivamente nos `params` (L2, L3, L5) e
 * consulta repetida após falha técnica (L3). Fixa o que foi comprovado e o que
 * continua conservador.
 */
import { describe, expect, it } from 'vitest';
import {
  adapt,
  agent,
  executed,
  lead,
  LIST_TOOL,
  report,
  toolCall,
  toolResult,
} from './millis-session-report-test-kit.js';

const DAY = { day: '2026-12-04' };
/** Forma observada com `include_metadata: true`: chave extra só em `function_calls[].params`. */
const withMetadata = (params: Record<string, unknown>, metadata: unknown = {}) =>
  executed(LIST_TOOL, { ...params, metadata });
const summary = (body: unknown) => {
  const out = adapt(body)!;
  return {
    ordering: out.event.report.ordering,
    issues: out.issues,
    divergences: out.functionCallDivergences,
    toolEntries: out.event.report.entries.filter((e) => e.kind === 'TOOL_CALL').length,
  };
};
/** L3: consulta, resultado de falha técnica, nova consulta idêntica, resultado com oferta. */
const retryChat = () => [
  agent('Vou consultar.'),
  toolCall({ id: 'q1', name: LIST_TOOL, args: DAY }),
  toolResult('q1', LIST_TOOL),
  agent('Tive um problema, vou tentar de novo.'),
  toolCall({ id: 'q2', name: LIST_TOOL, args: DAY }),
  toolResult('q2', LIST_TOOL),
  lead('Pode ser.'),
];

describe('B2-0 — metadata: causa estrutural comprovada, sem normalização', () => {
  it('fixture L2/L5: metadata só nos params ⇒ apenas EXTRA_PARAMS (argumentos comerciais iguais)', () => {
    const body = report(
      [toolCall({ id: 'a', name: LIST_TOOL, args: DAY }), toolResult('a', LIST_TOOL)],
      [withMetadata(DAY)],
    );
    expect(summary(body)).toMatchObject({
      ordering: 'UNKNOWN',
      issues: ['FUNCTION_CALLS_MISMATCH'],
      divergences: ['EXTRA_PARAMS'],
    });
  });

  it('opção A (ferramentas sem include_metadata): o mesmo relatório fica TIMELINE, sem issues', () => {
    const body = report(
      [toolCall({ id: 'a', name: LIST_TOOL, args: DAY }), toolResult('a', LIST_TOOL)],
      [executed(LIST_TOOL, DAY)],
    );
    expect(summary(body)).toMatchObject({ ordering: 'TIMELINE', issues: [], divergences: [] });
  });

  it('metadata nunca é ignorado: com conteúdo, ou divergente quando também está no chat', () => {
    const filled = report(
      [toolCall({ id: 'a', name: LIST_TOOL, args: DAY }), toolResult('a', LIST_TOOL)],
      [withMetadata(DAY, { campanha: 'x' })],
    );
    expect(summary(filled).divergences).toEqual(['EXTRA_PARAMS']);
    const inChat = report(
      [
        toolCall({ id: 'a', name: LIST_TOOL, args: { ...DAY, metadata: { a: 1 } } }),
        toolResult('a', LIST_TOOL),
      ],
      [withMetadata(DAY, { a: 2 })],
    );
    expect(summary(inChat).divergences).toEqual(['ARG_VALUE_DIFFERS']);
  });

  it('outras divergências continuam detectadas junto com metadata (valor, tipo, sessão)', () => {
    const value = report(
      [toolCall({ id: 'a', name: LIST_TOOL, args: DAY }), toolResult('a', LIST_TOOL)],
      [withMetadata({ day: '2026-12-05' })],
    );
    expect(summary(value).divergences).toEqual(['EXTRA_PARAMS', 'ARG_VALUE_DIFFERS']);
    const session = report(
      [toolCall({ id: 'a', name: LIST_TOOL, args: DAY }), toolResult('a', LIST_TOOL)],
      [executed(LIST_TOOL, { ...DAY, metadata: {} }, 'outra-sessao')],
    );
    expect(summary(session).issues).toContain('FUNCTION_CALL_SESSION_MISMATCH');
  });
});

describe('B2-0 — DUPLICATE_CALL: duplicidade efetiva × repetição legítima', () => {
  it('L3: nova consulta idêntica após falha (ids e resultados próprios) NÃO é duplicidade', () => {
    const body = report(retryChat(), [withMetadata(DAY), withMetadata(DAY)]);
    expect(summary(body)).toEqual({
      ordering: 'UNKNOWN',
      issues: ['FUNCTION_CALLS_MISMATCH'],
      divergences: ['EXTRA_PARAMS'],
      toolEntries: 2,
    });
  });

  it('a mesma repetição sem metadata é consistente: TIMELINE e as duas chamadas preservadas', () => {
    const body = report(retryChat(), [executed(LIST_TOOL, DAY), executed(LIST_TOOL, DAY)]);
    expect(summary(body)).toEqual({
      ordering: 'TIMELINE',
      issues: [],
      divergences: [],
      toolEntries: 2,
    });
  });

  it('execução registrada em dobro (uma chamada no chat, duas idênticas executadas) ⇒ DUPLICATE_CALL', () => {
    const body = report(
      [toolCall({ id: 'q1', name: LIST_TOOL, args: DAY }), toolResult('q1', LIST_TOOL)],
      [executed(LIST_TOOL, DAY), executed(LIST_TOOL, DAY)],
    );
    expect(summary(body).divergences).toEqual(['COUNT_DIFFERS', 'DUPLICATE_CALL']);
  });

  it('reentrega no chat (mesmo id repetido) ⇒ DUPLICATE_TOOL_CALL_ID', () => {
    const body = report(
      [
        toolCall({ id: 'q1', name: LIST_TOOL, args: DAY }),
        toolResult('q1', LIST_TOOL),
        toolCall({ id: 'q1', name: LIST_TOOL, args: DAY }),
        toolResult('q1', LIST_TOOL),
      ],
      [executed(LIST_TOOL, DAY)],
    );
    const out = summary(body);
    expect(out.issues).toContain('DUPLICATE_TOOL_CALL_ID');
    expect(out.divergences).toEqual(['COUNT_DIFFERS', 'DUPLICATE_CALL']);
  });

  it('execução a mais com argumentos diferentes ⇒ COUNT_DIFFERS, sem DUPLICATE_CALL', () => {
    const body = report(
      [toolCall({ id: 'q1', name: LIST_TOOL, args: DAY }), toolResult('q1', LIST_TOOL)],
      [executed(LIST_TOOL, DAY), executed(LIST_TOOL, { day: '2026-12-05' })],
    );
    expect(summary(body).divergences).toEqual(['COUNT_DIFFERS']);
  });
});
