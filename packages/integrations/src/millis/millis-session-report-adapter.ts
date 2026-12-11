import type {
  NormalizedSessionReportEvent,
  PostCallEndReason,
  ProviderWebhookNormalizer,
  ProviderWebhookRequest,
} from '@voice-agent/contracts';
import {
  checkFunctionCalls,
  type FunctionCallDivergence,
} from './millis-session-report-consistency.js';
import { chatEntries } from './millis-session-report-entries.js';
import {
  parseMillisSessionReport,
  type MillisSessionReport,
} from './millis-session-report-parse.js';

/**
 * E2-V / DEC-077 — adaptador Millis → `PostCallReport` (`PROVIDER-UNVERIFIED`,
 * baseado em UMA amostra anonimizada; ver `docs/architecture/E2V_RESEARCH_AND_VALIDATION.md`).
 *
 * - Referência da chamada = `session_id` do PROVEDOR. `metadata`, `call_id` e
 *   `agent_id` NÃO identificam a tentativa (metadata é ecoada do que enviamos;
 *   os outros vieram nulos). O tenant continua resolvido só no servidor.
 * - Integridade (A3): truncamento ou mensagem fora do formato ⇒ `INCOMPLETE`
 *   (uma fala pode ter sido perdida), separado da confiança na ordem.
 * - Ordem: o `chat` coincidiu, mensagem a mensagem, com a linha do tempo do
 *   exp. 5; `TIMELINE` só quando o formato e a conferência cruzada passam,
 *   senão `UNKNOWN` (revisão). Não há timestamps nem marca de interrupção.
 * - Fim (B2-1, `END_STATUS_MAP`): `user-ended` ⇒ `LEAD_HANGUP` (observado em
 *   L1, L2 e L5, encerramento pelo interlocutor); `timeout` ⇒
 *   `TIMEOUT_UNSPECIFIED` (nunca inatividade nem desinteresse); estados só
 *   documentados (`agent-ended`, `error`, `api-ended`) são mapeados e
 *   sinalizados como NÃO observados; `error_message` ⇒ `ERROR`; o resto ⇒
 *   `UNKNOWN`. O motivo de fim é REGISTRO: nenhuma decisão comercial (aceite,
 *   opt-out, desinteresse) o usa — desligar não é recusa nem opt-out.
 * - Autenticação NÃO é feita aqui (ver `millis-report-query-token-authenticator.ts`).
 */

export interface MillisSessionReportOptions {
  /** Nome publicado na Millis → nome da ferramenta no VAP (sem mapa: nome como veio). */
  readonly toolNames?: ReadonlyMap<string, string>;
}

export type EndStatusEvidence = 'OBSERVED' | 'DOCUMENTED_NOT_OBSERVED' | 'UNRECOGNIZED' | 'ABSENT';

export interface MillisSessionReportAdaptation {
  readonly event: NormalizedSessionReportEvent;
  /** Desvios que tornaram a ordem `UNKNOWN` (diagnóstico; sem dados pessoais). */
  readonly issues: readonly string[];
  /** B2-0: categorias da divergência `chat` × `function_calls` (sem valores). */
  readonly functionCallDivergences: readonly FunctionCallDivergence[];
  /** B2-1: base do motivo de fim (observado em telefonia, só documentado, etc.). */
  readonly endStatusEvidence: EndStatusEvidence;
  /** Campos fora do vocabulário observado (diagnóstico; sem efeito na decisão). */
  readonly unknownFields: { readonly topLevel: number; readonly messages: number };
}

/**
 * Valores de `call_status` → motivo neutro. `OBSERVED` = visto em telefonia real
 * (E2-V2, `E2V2_RESULTS.md` C3); `DOCUMENTED_NOT_OBSERVED` = só documentação.
 */
const END_STATUS_MAP: Readonly<Record<string, readonly [PostCallEndReason, EndStatusEvidence]>> = {
  'user-ended': ['LEAD_HANGUP', 'OBSERVED'],
  timeout: ['TIMEOUT_UNSPECIFIED', 'OBSERVED'],
  'agent-ended': ['AGENT_ENDED', 'DOCUMENTED_NOT_OBSERVED'],
  error: ['ERROR', 'DOCUMENTED_NOT_OBSERVED'],
  'api-ended': ['UNKNOWN', 'DOCUMENTED_NOT_OBSERVED'],
};

const MAX_DURATION_SECONDS = 86_400;
/** Desvios em que uma FALA pode ter sido perdida (A3): histórico incompleto, além de fora de ordem. */
const SPEECH_LOSS_ISSUES = new Set([
  'TEXT_TRUNCATED',
  'ENTRIES_TRUNCATED',
  'UNRECOGNIZED_MESSAGE',
  'TOOL_ARGUMENTS_INVALID',
  'SPEECH_UNREADABLE',
  'STRUCTURE_UNINSPECTED',
]);
/** 2000-01-01 … 2100-01-01: fora disso a época não é plausível (usa o recebimento). */
const EPOCH_RANGE = [946_684_800, 4_102_444_800] as const;

function lookupStatus(status: string | null): readonly [PostCallEndReason, EndStatusEvidence] {
  if (status === null) return ['UNKNOWN', 'ABSENT'];
  const mapped = Object.hasOwn(END_STATUS_MAP, status) ? END_STATUS_MAP[status] : undefined;
  return mapped ?? ['UNKNOWN', 'UNRECOGNIZED'];
}

function endOf(report: MillisSessionReport): readonly [PostCallEndReason, EndStatusEvidence] {
  const [reason, evidence] = lookupStatus(report.callStatus);
  return [report.errorMessage?.trim() ? 'ERROR' : reason, evidence];
}

function durationOf(report: MillisSessionReport): number | null {
  const { duration } = report;
  return duration !== null && duration >= 0 && duration <= MAX_DURATION_SECONDS ? duration : null;
}

function occurredAtOf(report: MillisSessionReport, receivedAt: Date): string {
  const epoch = report.endedAtEpochSeconds;
  const plausible = epoch !== null && epoch >= EPOCH_RANGE[0] && epoch <= EPOCH_RANGE[1];
  return (plausible ? new Date(epoch * 1000) : receivedAt).toISOString();
}

export function adaptMillisSessionReport(
  request: ProviderWebhookRequest,
  options: MillisSessionReportOptions = {},
): MillisSessionReportAdaptation | null {
  const report = parseMillisSessionReport(request.rawBody);
  if (!report) return null;
  const issues = new Set<string>();
  const { entries, toolCalls, unknownMessageFields } = chatEntries(
    report,
    options.toolNames ?? new Map(),
    issues,
  );
  const functionCallDivergences = checkFunctionCalls(report, toolCalls, issues);
  const [endReason, endStatusEvidence] = endOf(report);
  const event: NormalizedSessionReportEvent = {
    kind: 'SESSION_REPORT',
    providerEventId: null,
    providerCallReference: report.sessionId,
    occurredAt: occurredAtOf(report, request.receivedAt),
    report: {
      ordering: issues.size === 0 ? 'TIMELINE' : 'UNKNOWN',
      integrity: [...issues].some((issue) => SPEECH_LOSS_ISSUES.has(issue))
        ? 'INCOMPLETE'
        : 'COMPLETE',
      entries,
      endReason,
      durationSeconds: durationOf(report),
    },
  };
  return {
    event,
    issues: [...issues].sort(),
    functionCallDivergences,
    endStatusEvidence,
    unknownFields: { topLevel: report.unknownTopLevelKeys, messages: unknownMessageFields },
  };
}

/** Normalizador SÓ do canal de relatório; a composição com outros canais é da fiação (E3). */
export function createMillisSessionReportNormalizer(
  options: MillisSessionReportOptions = {},
): ProviderWebhookNormalizer {
  return { normalize: (request) => adaptMillisSessionReport(request, options)?.event ?? null };
}
