import { randomBytes } from 'node:crypto';
import type { FetchLike } from './provider-http.js';

/**
 * B2-3 — SIMULADOR HTTP dos fornecedores da telefonia nativa (Millis REST e
 * Twilio REST) para testes de ponta a ponta sem rede: registra cada pedido,
 * mantém agentes e chamadas em memória e permite injetar falhas (status HTTP
 * ou ausência de resposta) na próxima chamada de uma rota.
 */
export type SimulatedRoute =
  'createAgent' | 'deleteAgent' | 'listAgents' | 'callLogs' | 'createCall' | 'fetchCall';
export type SimulatedFailure = { readonly status: number; readonly body?: unknown } | 'NO_RESPONSE';

export interface SimulatedRequest {
  readonly route: SimulatedRoute;
  readonly method: string;
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string | undefined;
}

interface SimulatorState {
  readonly requests: SimulatedRequest[];
  readonly agents: Map<string, { readonly name: string; readonly body: Record<string, unknown> }>;
  readonly deletedAgents: string[];
  readonly calls: Map<string, { readonly form: URLSearchParams; status: string }>;
  /** Histórico (`GET /call-logs?agent_id=`) devolvido por agente. */
  readonly history: Map<string, unknown[]>;
}

export interface NativeProviderSimulator extends SimulatorState {
  readonly fetch: FetchLike;
  failNext(route: SimulatedRoute, failure: SimulatedFailure): void;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const ROUTES: ReadonlyArray<readonly [RegExp, string, SimulatedRoute]> = [
  [/\/Calls\.json$/, 'POST', 'createCall'],
  [/\/Calls\/CA[0-9a-f]{32}\.json$/, 'GET', 'fetchCall'],
  [/^\/agents$/, 'POST', 'createAgent'],
  [/^\/agents$/, 'GET', 'listAgents'],
  [/^\/agents\/[^/]+$/, 'DELETE', 'deleteAgent'],
  [/^\/call-logs$/, 'GET', 'callLogs'],
];

const routeOf = (method: string, url: URL): SimulatedRoute | null =>
  ROUTES.find(([path, verb]) => verb === method && path.test(url.pathname))?.[2] ?? null;

const lastSegment = (url: URL) => decodeURIComponent(url.pathname.split('/').pop()!);

type Handler = (url: URL, body: string | undefined) => Response;

function agentHandlers(state: SimulatorState) {
  let counter = 0;
  return {
    createAgent(_url: URL, body: string | undefined) {
      const parsed = JSON.parse(body ?? '{}') as Record<string, unknown>;
      const id = `agt_${(counter += 1)}`;
      state.agents.set(id, { name: String(parsed.name), body: parsed });
      return json(200, { id });
    },
    deleteAgent(url: URL) {
      const id = lastSegment(url);
      if (!state.agents.delete(id)) return json(404, { detail: 'not found' });
      state.deletedAgents.push(id);
      return json(200, { success: true });
    },
    listAgents: () =>
      json(
        200,
        [...state.agents].map(([id, a]) => ({ id, name: a.name })),
      ),
    callLogs: (url: URL) =>
      json(200, { items: state.history.get(url.searchParams.get('agent_id') ?? '') ?? [] }),
  };
}

function callHandlers(state: SimulatorState) {
  return {
    createCall(_url: URL, body: string | undefined) {
      const sid = `CA${randomBytes(16).toString('hex')}`;
      state.calls.set(sid, { form: new URLSearchParams(body), status: 'queued' });
      return json(201, { sid, status: 'queued' });
    },
    fetchCall(url: URL) {
      const sid = lastSegment(url).replace('.json', '');
      const call = state.calls.get(sid);
      return call ? json(200, { sid, status: call.status }) : json(404, { message: 'not found' });
    },
  };
}

function simulatedFetch(
  state: SimulatorState,
  failures: Map<SimulatedRoute, SimulatedFailure[]>,
): FetchLike {
  const handlers: Record<SimulatedRoute, Handler> = {
    ...agentHandlers(state),
    ...callHandlers(state),
  };
  return async (input, init) => {
    const url = new URL(input);
    const method = init.method ?? 'GET';
    const route = routeOf(method, url);
    if (!route) return json(404, {});
    const body = typeof init.body === 'string' ? init.body : undefined;
    const headers = { ...(init.headers as Record<string, string>) };
    state.requests.push({ route, method, url: input, headers, body });
    const failure = failures.get(route)?.shift();
    if (failure === 'NO_RESPONSE') throw new Error('simulated network failure');
    if (failure) return json(failure.status, failure.body ?? {});
    return handlers[route](url, body);
  };
}

export function createNativeProviderSimulator(): NativeProviderSimulator {
  const state: SimulatorState = {
    requests: [],
    agents: new Map(),
    deletedAgents: [],
    calls: new Map(),
    history: new Map(),
  };
  const failures = new Map<SimulatedRoute, SimulatedFailure[]>();
  return {
    ...state,
    fetch: simulatedFetch(state, failures),
    failNext(route, failure) {
      failures.set(route, [...(failures.get(route) ?? []), failure]);
    },
  };
}
