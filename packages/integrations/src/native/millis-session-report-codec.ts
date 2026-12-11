import {
  postCallReportSchema,
  type PostCallReport,
  type SessionReportCodec,
  type SessionReportIdentity,
} from '@voice-agent/contracts';
import { adaptMillisSessionReport } from '../millis/millis-session-report-adapter.js';
import { MILLIS_TOOL_NAMES } from './millis-agent-body.js';
import { isRecord } from './provider-http.js';

/**
 * B2-2 — codec do relatório da Millis para a caixa de entrada durável.
 *
 * Minimização (D-06 item 1): ficam só os campos que o adaptador do Grupo 1
 * lê, mais identificadores e custo. Saem `agent_config` (prompt e URLs com
 * token), `voip` (números), `recording`, `metadata`, `carrier_call_log` e
 * `call_analysis`. A quantidade de chaves de topo desconhecidas é guardada
 * (diagnóstico), sem o conteúdo delas.
 */
const KEPT_KEYS = [
  'session_id',
  'agent_id',
  'call_id',
  'chat',
  'function_calls',
  'call_status',
  'error_message',
  'duration',
  'ts',
  'call_metrics/call_end_ts',
  'cost_breakdown',
  'chars_used',
] as const;

const DROPPED_KNOWN = new Set([
  'agent_config',
  'voip',
  'recording',
  'metadata',
  'carrier_call_log',
  'call_analysis',
  'call_metrics',
  'call_metrics/utterance_latency',
  'campaign_id',
]);

export const MINIMIZED_UNKNOWN_KEYS_FIELD = '_vap_unknown_top_level_keys';

function parse(rawBody: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(rawBody);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

export function minimizeMillisSessionReport(rawBody: string): Record<string, unknown> | null {
  const body = parse(rawBody);
  if (!body || typeof body.session_id !== 'string') return null;
  const kept: Record<string, unknown> = {};
  for (const key of KEPT_KEYS) if (key in body) kept[key] = body[key];
  const unknown = Object.keys(body).filter(
    (key) => !DROPPED_KNOWN.has(key) && !(KEPT_KEYS as readonly string[]).includes(key),
  ).length;
  if (unknown > 0) kept[MINIMIZED_UNKNOWN_KEYS_FIELD] = unknown;
  return kept;
}

function identityOf(body: Record<string, unknown>): SessionReportIdentity | null {
  const sessionRef = typeof body.session_id === 'string' ? body.session_id.trim() : '';
  if (!sessionRef || sessionRef.length > 128) return null;
  const agentRef = typeof body.agent_id === 'string' && body.agent_id ? body.agent_id : null;
  return { sessionRef, agentRef };
}

function normalizeOf(body: Record<string, unknown>, receivedAt: Date): PostCallReport | null {
  const { [MINIMIZED_UNKNOWN_KEYS_FIELD]: _diagnostic, ...report } = body;
  const adapted = adaptMillisSessionReport(
    { provider: 'millis', headers: {}, rawBody: JSON.stringify(report), receivedAt },
    { toolNames: MILLIS_TOOL_NAMES },
  );
  const parsed = postCallReportSchema.safeParse(adapted?.event.report);
  return parsed.success ? parsed.data : null;
}

export const millisSessionReportCodec: SessionReportCodec = {
  minimize: minimizeMillisSessionReport,
  identity: identityOf,
  normalize: normalizeOf,
};
