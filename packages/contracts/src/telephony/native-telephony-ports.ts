import type { PostCallReport } from '../scheduling/post-call-report.js';

/**
 * B2-3 — portas NEUTRAS da telefonia nativa (operadora com fluxo de mídia →
 * agente conversacional do fornecedor). Nenhum formato de fornecedor aqui:
 * as implementações vivem em `packages/integrations`. Toda resposta
 * incerta é `UNKNOWN` — nunca presumida como sucesso nem como falha.
 */

/** Parâmetro de ferramenta exposto ao agente temporário. */
export interface TemporaryAgentToolParam {
  readonly name: string;
  readonly type: 'string' | 'number';
  readonly description: string;
  readonly required: boolean;
}

export interface TemporaryAgentTool {
  /** Nome canônico da VAP (ex.: `scheduling.find_slots`). */
  readonly canonicalName: string;
  readonly description: string;
  readonly params: readonly TemporaryAgentToolParam[];
}

/**
 * Agente EXCLUSIVO de uma tentativa, derivado do snapshot publicado. Os
 * segredos (credencial das ferramentas, token do relatório) só existem aqui,
 * em memória; o banco guarda apenas os hashes.
 */
export interface TemporaryAgentSpec {
  /** Nome determinístico (inclui a tentativa): permite achar órfãos no fornecedor. */
  readonly name: string;
  readonly prompt: string;
  readonly firstMessage: string;
  readonly languageCode: string;
  readonly voice: { readonly provider: string; readonly voiceId: string };
  readonly llmModel?: string | undefined;
  readonly maxDurationSeconds: number;
  readonly maxIdleSeconds: number;
  readonly tools: readonly TemporaryAgentTool[];
  /** Base HTTPS das ferramentas; o nome da ferramenta vai no caminho. */
  readonly toolEndpointBase: string;
  readonly toolCredential: string;
  /** URL HTTPS do relatório, já com o token por tentativa. */
  readonly reportEndpointUrl: string;
}

export type CreateAgentResult =
  | { readonly kind: 'CREATED'; readonly agentRef: string }
  | { readonly kind: 'REJECTED'; readonly reason: string }
  | { readonly kind: 'UNKNOWN'; readonly reason: string };

export type DeleteAgentResult = 'DELETED' | 'NOT_FOUND' | 'FAILED';

/** Histórico de sessões do agente no fornecedor (recuperação de relatório ausente). */
export type SessionHistoryResult =
  | { readonly kind: 'FOUND'; readonly rawReports: readonly string[] }
  | { readonly kind: 'NONE' }
  | { readonly kind: 'UNAVAILABLE' };

export type FindAgentsResult =
  | { readonly kind: 'FOUND'; readonly agentRefs: readonly string[] }
  | { readonly kind: 'UNAVAILABLE' };

export interface ConversationAgentProviderPort {
  readonly providerName: string;
  createAgent(spec: TemporaryAgentSpec): Promise<CreateAgentResult>;
  deleteAgent(agentRef: string): Promise<DeleteAgentResult>;
  /** Busca por nome exato (órfãos criados sem o retorno gravado). */
  findAgentsByName(name: string): Promise<FindAgentsResult>;
  fetchSessionHistory(agentRef: string): Promise<SessionHistoryResult>;
}

export interface PlaceCallRequest {
  readonly to: string;
  readonly from: string;
  readonly agentRef: string;
  /** URL HTTPS do status da chamada, já com o token por tentativa. */
  readonly statusCallbackUrl: string;
  readonly ringTimeoutSeconds: number;
  readonly timeLimitSeconds: number;
}

export type PlaceCallResult =
  | { readonly kind: 'ACCEPTED'; readonly callRef: string }
  | { readonly kind: 'REJECTED'; readonly reason: string }
  | { readonly kind: 'UNKNOWN'; readonly reason: string };

export type CallLookupResult =
  | { readonly kind: 'EXISTS'; readonly finished: boolean }
  | { readonly kind: 'NOT_FOUND' }
  | { readonly kind: 'UNAVAILABLE' };

export interface PstnCallProviderPort {
  readonly providerName: string;
  placeCall(request: PlaceCallRequest): Promise<PlaceCallResult>;
  lookupCall(callRef: string): Promise<CallLookupResult>;
}

/** Identidade declarada no relatório: só serve para CONFERIR a correlação feita pela credencial. */
export interface SessionReportIdentity {
  readonly sessionRef: string;
  readonly agentRef: string | null;
}

/**
 * Codec NEUTRO do relatório pós-chamada (implementação no pacote de
 * integrações). `minimize` remove do corpo tudo o que não é necessário ao
 * reprocessamento (D-06 item 1); `normalize` produz o relatório canônico.
 */
export interface SessionReportCodec {
  minimize(rawBody: string): Record<string, unknown> | null;
  identity(body: Record<string, unknown>): SessionReportIdentity | null;
  normalize(body: Record<string, unknown>, receivedAt: Date): PostCallReport | null;
}
