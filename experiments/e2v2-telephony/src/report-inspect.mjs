/**
 * E2-V2 — inspeção ESTRUTURAL do relatório pós-chamada real (C1, C3, C8),
 * sem interpretar linguagem (a interpretação é do código da VAP, em
 * `tools/analyze-with-vap.mjs`).
 *
 * Profundidade (C8 e requisito da E4): reproduz o percurso do adaptador da
 * VAP (`millis-session-report-parse.ts`, `containsSpeech`): nos campos NÃO
 * estruturais das mensagens `user`/`assistant`, objetos e listas a partir da
 * profundidade 8 não são inspecionados. Cada nó assim é listado em
 * `uninspectedPaths`; pelo requisito da E4 (07/12/2026) qualquer um deles
 * deve tornar o histórico INCOMPLETO — `conservativeIntegrity` aplica essa
 * regra aqui, para comparação com o resultado atual da VAP.
 */
import { createHash } from 'node:crypto';

export const ADAPTER_DEPTH_LIMIT = 8;
const STRUCTURAL_KEYS = new Set(['role', 'content', 'tool_calls', 'name', 'id', 'type']);
const TOP_LEVEL_KNOWN = new Set([
  'chat',
  'function_calls',
  'session_id',
  'metadata',
  'call_id',
  'agent_id',
  'call_status',
  'error_message',
  'duration',
  'ts',
  'call_metrics',
  'call_metrics/call_end_ts',
  'call_metrics/utterance_latency',
  'cost_breakdown',
  'chars_used',
  'agent_config',
  'voip',
  'recording',
  'call_analysis',
  'carrier_call_log',
  'campaign_id',
]);

const isObject = (value) => typeof value === 'object' && value !== null;
const hasText = (value) =>
  typeof value === 'string' && /[\p{L}\p{N}]/u.test(value.normalize('NFKC'));

export function maxDepth(value, depth = 0) {
  if (!isObject(value)) return depth;
  const inner = Object.values(value);
  if (inner.length === 0) return depth + 1;
  return Math.max(...inner.map((item) => maxDepth(item, depth + 1)));
}

/** Nós (objeto/lista não vazios) que o adaptador deixa de inspecionar. */
function uninspected(value, path, depth, out) {
  if (!isObject(value)) return;
  if (depth >= ADAPTER_DEPTH_LIMIT) {
    if (Object.keys(value).length > 0) out.push(path);
    return;
  }
  for (const [key, inner] of Object.entries(value)) {
    uninspected(inner, `${path}.${key}`, depth + 1, out);
  }
}

/** Caminhos com texto fora de `content` nas mensagens de fala (metadado textual ⇒ revisão). */
function textOutsideContent(value, path, out) {
  if (typeof value === 'string') {
    if (hasText(value)) out.push(path);
    return;
  }
  if (!isObject(value)) return;
  for (const [key, inner] of Object.entries(value))
    textOutsideContent(inner, `${path}.${key}`, out);
}

function inspectChat(chat) {
  const uninspectedPaths = [];
  const textualPaths = [];
  const roles = {};
  chat.forEach((message, index) => {
    if (!isObject(message)) return;
    roles[message.role ?? '?'] = (roles[message.role ?? '?'] ?? 0) + 1;
    if (message.role !== 'user' && message.role !== 'assistant') return;
    for (const [key, value] of Object.entries(message)) {
      if (STRUCTURAL_KEYS.has(key)) continue;
      const path = `chat[${index}].${key}`;
      uninspected(value, path, 0, uninspectedPaths);
      textOutsideContent(value, path, textualPaths);
    }
  });
  return { roles, uninspectedPaths, textualPaths };
}

export function inspectReport(rawBody) {
  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return { parsed: false, digest: digestOf(rawBody) };
  }
  const chat = Array.isArray(body?.chat) ? body.chat : null;
  const chatInfo = chat ? inspectChat(chat) : { roles: {}, uninspectedPaths: [], textualPaths: [] };
  return {
    parsed: true,
    digest: digestOf(rawBody),
    bytes: Buffer.byteLength(rawBody),
    topLevelKeys: Object.keys(body ?? {}).sort(),
    unknownTopLevelKeys: Object.keys(body ?? {}).filter((key) => !TOP_LEVEL_KNOWN.has(key)),
    maxDepth: maxDepth(body),
    chatLength: chat?.length ?? null,
    ...chatInfo,
    functionCalls: Array.isArray(body?.function_calls) ? body.function_calls.length : null,
    callStatus: body?.call_status ?? null,
    errorMessage: body?.error_message ?? null,
    duration: body?.duration ?? null,
    hasAgentId: typeof body?.agent_id === 'string' && body.agent_id.length > 0,
    hasCallId: typeof body?.call_id === 'string' && body.call_id.length > 0,
    metadataKeys: isObject(body?.metadata) ? Object.keys(body.metadata).sort() : [],
    carrierCallLog: describeShape(body?.carrier_call_log),
    conservativeIntegrity: chatInfo.uninspectedPaths.length > 0 ? 'INCOMPLETE' : 'AS_ADAPTER',
  };
}

/** Forma (tipo e chaves) sem valores — `carrier_call_log` veio vazio no navegador (E2-V). */
function describeShape(value) {
  if (value === undefined) return 'ABSENT';
  if (value === null) return 'null';
  if (!isObject(value)) return typeof value;
  return { type: Array.isArray(value) ? 'array' : 'object', keys: Object.keys(value).sort() };
}

export function digestOf(rawBody) {
  return createHash('sha256').update(String(rawBody)).digest('hex');
}
