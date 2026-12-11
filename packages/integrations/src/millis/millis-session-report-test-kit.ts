import { canonicalReadback, type ProviderWebhookRequest } from '@voice-agent/contracts';
import { adaptMillisSessionReport } from './millis-session-report-adapter.js';

/**
 * B2-0 — relatórios Millis INTEIRAMENTE SINTÉTICOS (nenhuma fala, valor ou
 * identificador real) para a matriz de testes do adaptador. Reproduzem os
 * comportamentos estruturais observados no laboratório (contagens, papéis,
 * `session_id` injetado, `user-ended`/`timeout`) e as causas possíveis do
 * `FUNCTION_CALLS_MISMATCH`, sem afirmar qual delas ocorreu nas ligações reais.
 */

export const SYNTHETIC_SESSION = 'sessao-sintetica-01';
export const BOOKING_TOOL = 'scheduling_request_booking';
export const LIST_TOOL = 'scheduling_list_slots';
export const TOOL_NAMES = new Map([
  [BOOKING_TOOL, 'scheduling.request_booking'],
  [LIST_TOOL, 'scheduling.list_slots'],
]);
export const INTENT = {
  listRevision: 1,
  option: 2,
  startsAt: '2026-12-04T12:00:00.000Z',
  timeZone: 'America/Sao_Paulo',
};
export const BOOKING_ARGS = { listRevision: 1, option: 2, leadConfirmation: 'confirmado' };

export type Message = Record<string, unknown>;
export interface SyntheticCall {
  readonly id: string;
  readonly name: string;
  /** Argumentos como o `chat` os traz (string JSON); padrão: `JSON.stringify(args)`. */
  readonly rawArguments?: string;
  readonly args?: Record<string, unknown>;
}

export const agent = (content: string | null, extra: Message = {}): Message => ({
  role: 'assistant',
  content,
  ...extra,
});
export const lead = (content: string | null, extra: Message = {}): Message => ({
  role: 'user',
  content,
  ...extra,
});

export function toolCall(...calls: SyntheticCall[]): Message {
  return agent(null, {
    tool_calls: calls.map((call) => ({
      id: call.id,
      type: 'function',
      function: {
        name: call.name,
        arguments: call.rawArguments ?? JSON.stringify(call.args ?? {}),
      },
    })),
  });
}

export const toolResult = (id: string, name: string): Message => ({
  role: 'tool',
  name,
  tool_call_id: id,
  content: '{"status":"ok"}',
});

/** `function_calls` com o `session_id` injetado (observado na amostra da E2-V). */
export const executed = (
  name: string,
  params: Record<string, unknown>,
  session = SYNTHETIC_SESSION,
) => ({
  name,
  params: { ...params, session_id: session },
  result: '{}',
});

export function report(
  chat: Message[],
  functionCalls: unknown[] | undefined,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    session_id: SYNTHETIC_SESSION,
    call_status: 'user-ended',
    duration: 60,
    chat,
    ...(functionCalls === undefined ? {} : { function_calls: functionCalls }),
    ...extra,
  };
}

/** Roteiro de agendamento: leitura canônica, resposta do lead, pedido e resultado. */
export function bookingReport(
  leadReply: string | null,
  options: { readonly afterRequest?: Message[]; readonly params?: Record<string, unknown> } = {},
) {
  return report(
    [
      agent(canonicalReadback(INTENT.startsAt, INTENT.timeZone)),
      ...(leadReply === null ? [] : [lead(leadReply)]),
      toolCall({ id: 'c1', name: BOOKING_TOOL, args: BOOKING_ARGS }),
      toolResult('c1', BOOKING_TOOL),
      ...(options.afterRequest ?? []),
    ],
    [executed(BOOKING_TOOL, options.params ?? BOOKING_ARGS)],
  );
}

const RECEIVED = new Date('2026-12-11T12:00:00.000Z');

export function request(body: unknown): ProviderWebhookRequest {
  return {
    provider: 'millis',
    headers: {},
    rawBody: typeof body === 'string' ? body : JSON.stringify(body),
    receivedAt: RECEIVED,
  };
}

export const adapt = (body: unknown) =>
  adaptMillisSessionReport(request(body), { toolNames: TOOL_NAMES });

/** Aninha `leaf` em `depth` objetos `{ n: ... }`. */
export function nested(leaf: unknown, depth: number): unknown {
  let value = leaf;
  for (let i = 0; i < depth; i += 1) value = { n: value };
  return value;
}
