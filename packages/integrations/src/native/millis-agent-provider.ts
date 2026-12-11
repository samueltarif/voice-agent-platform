import type {
  ConversationAgentProviderPort,
  CreateAgentResult,
  DeleteAgentResult,
  FindAgentsResult,
  SessionHistoryResult,
  TemporaryAgentSpec,
} from '@voice-agent/contracts';
import { buildMillisAgentBody } from './millis-agent-body.js';
import {
  isRecord,
  requireHttpsBase,
  sendProviderRequest,
  type FetchLike,
  type HttpOutcome,
} from './provider-http.js';

/**
 * B2-3 — agente temporário na Millis (REST documentado: `POST /agents`,
 * `DELETE /agents/{id}`, `GET /call-logs?agent_id=`; comprovados no Bloco 1).
 * `GET /agents` (busca de órfãos por nome) NÃO foi comprovado: resposta fora
 * do formato esperado ⇒ `UNAVAILABLE` e o órfão vai para revisão manual.
 *
 * Criação: 2xx com id ⇒ CREATED; 4xx ⇒ REJECTED (nada criado); 5xx, timeout
 * ou corpo ilegível ⇒ UNKNOWN (o agente PODE existir: a varredura procura).
 */
export interface MillisAgentProviderOptions {
  readonly apiBase: string;
  readonly privateKey: string;
  readonly fetchImpl: FetchLike;
  readonly timeoutMs?: number;
  readonly historyLimit?: number;
}

const ok = (o: HttpOutcome) => o.kind === 'RESPONSE' && o.status >= 200 && o.status < 300;

function listOf(json: unknown): unknown[] | null {
  if (Array.isArray(json)) return json;
  if (!isRecord(json)) return null;
  for (const key of ['items', 'data', 'agents', 'call_logs']) {
    if (Array.isArray(json[key])) return json[key] as unknown[];
  }
  return null;
}

function createdOf(outcome: HttpOutcome): CreateAgentResult {
  if (outcome.kind === 'NO_RESPONSE') return { kind: 'UNKNOWN', reason: 'NO_RESPONSE' };
  if (ok(outcome) && isRecord(outcome.json) && typeof outcome.json.id === 'string') {
    return { kind: 'CREATED', agentRef: outcome.json.id };
  }
  if (outcome.status >= 400 && outcome.status < 500) {
    return { kind: 'REJECTED', reason: `HTTP_${outcome.status}` };
  }
  return { kind: 'UNKNOWN', reason: ok(outcome) ? 'AMBIGUOUS_RESPONSE' : `HTTP_${outcome.status}` };
}

export function createMillisAgentProvider(
  options: MillisAgentProviderOptions,
): ConversationAgentProviderPort {
  if (options.privateKey.length < 16) throw new Error('chave privada da Millis ausente');
  const base = requireHttpsBase(options.apiBase, 'API da Millis');
  const timeoutMs = options.timeoutMs ?? 10_000;
  const call = (method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown) =>
    sendProviderRequest(options.fetchImpl, {
      method,
      url: new URL(path, base).toString(),
      headers: {
        authorization: options.privateKey,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      timeoutMs,
    });
  return {
    providerName: 'millis',
    async createAgent(spec: TemporaryAgentSpec) {
      return createdOf(await call('POST', '/agents', buildMillisAgentBody(spec)));
    },
    async deleteAgent(agentRef: string): Promise<DeleteAgentResult> {
      const outcome = await call('DELETE', `/agents/${encodeURIComponent(agentRef)}`);
      if (ok(outcome)) return 'DELETED';
      return outcome.kind === 'RESPONSE' && outcome.status === 404 ? 'NOT_FOUND' : 'FAILED';
    },
    async findAgentsByName(name: string): Promise<FindAgentsResult> {
      const outcome = await call('GET', '/agents');
      const items = ok(outcome) && outcome.kind === 'RESPONSE' ? listOf(outcome.json) : null;
      if (!items) return { kind: 'UNAVAILABLE' };
      const refs = items
        .filter((item) => isRecord(item) && item.name === name && typeof item.id === 'string')
        .map((item) => (item as { id: string }).id);
      return { kind: 'FOUND', agentRefs: refs };
    },
    async fetchSessionHistory(agentRef: string): Promise<SessionHistoryResult> {
      const limit = options.historyLimit ?? 5;
      const path = `/call-logs?agent_id=${encodeURIComponent(agentRef)}&limit=${limit}`;
      const outcome = await call('GET', path);
      const items = ok(outcome) && outcome.kind === 'RESPONSE' ? listOf(outcome.json) : null;
      if (!items) return { kind: 'UNAVAILABLE' };
      const reports = items.filter(isRecord).map((item) => JSON.stringify(item));
      return reports.length > 0 ? { kind: 'FOUND', rawReports: reports } : { kind: 'NONE' };
    },
  };
}
