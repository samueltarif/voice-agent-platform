import { isSilentUtterance } from '@voice-agent/contracts';

/**
 * B2-1 (AUD-12, AGY-17) — percursos ITERATIVOS e limitados do relatório:
 * profundidade dos argumentos e procura de fala nos campos não estruturais.
 * Nenhuma recursão (sem estouro de pilha) e teto de nós (sem processamento
 * descontrolado). O que fica além dos limites é NÃO INSPECIONADO, nunca
 * presumido vazio.
 */

/** AGY-17: argumentos de ferramenta além desta profundidade não são confiáveis nem comparados. */
export const MAX_ARGUMENT_DEPTH = 16;

/** Verificação ITERATIVA de profundidade (sem recursão). */
export function exceedsDepth(value: unknown, maxDepth: number): boolean {
  const stack: Array<{ node: unknown; depth: number }> = [{ node: value, depth: 0 }];
  while (stack.length > 0) {
    const { node, depth } = stack.pop()!;
    if (typeof node !== 'object' || node === null) continue;
    if (depth >= maxDepth) return true;
    for (const inner of Object.values(node)) stack.push({ node: inner, depth: depth + 1 });
  }
  return false;
}

/** Mesmo limite do analisador do laboratório (`report-inspect.mjs`, C8). */
export const SPEECH_SCAN_MAX_DEPTH = 8;
/** Teto de nós visitados por mensagem: acima disso o restante não é inspecionado. */
export const SPEECH_SCAN_MAX_NODES = 2_000;

export type SpeechScan = 'NONE' | 'SPEECH' | 'UNINSPECTED';

/**
 * B2-1 (AUD-12/AGY-17): percurso ITERATIVO (sem recursão, sem estouro de pilha)
 * dos campos não estruturais. Texto que não é silêncio ⇒ `SPEECH`. Objeto ou
 * lista não vazios além da profundidade, ou nós além do teto ⇒ `UNINSPECTED`
 * (antes eram ignorados e o histórico ficava, indevidamente, completo).
 */
interface ScanState {
  readonly stack: Array<{ readonly node: unknown; readonly depth: number }>;
  visited: number;
  uninspected: boolean;
}

/** Visita um nó; `true` = fala encontrada. Filhos vão para a pilha (sem recursão). */
function visitNode(state: ScanState, node: unknown, depth: number): boolean {
  if (typeof node === 'string') return !isSilentUtterance(node);
  if (typeof node !== 'object' || node === null) return false;
  const inner = Object.values(node);
  if (inner.length === 0) return false;
  state.visited += 1;
  if (depth >= SPEECH_SCAN_MAX_DEPTH || state.visited > SPEECH_SCAN_MAX_NODES) {
    state.uninspected = true;
    return false;
  }
  for (const value of inner) state.stack.push({ node: value, depth: depth + 1 });
  return false;
}

export function scanForSpeech(values: readonly unknown[]): SpeechScan {
  const state: ScanState = {
    stack: values.map((node) => ({ node, depth: 0 })),
    visited: 0,
    uninspected: false,
  };
  while (state.stack.length > 0) {
    const { node, depth } = state.stack.pop()!;
    if (visitNode(state, node, depth)) return 'SPEECH';
  }
  return state.uninspected ? 'UNINSPECTED' : 'NONE';
}

/** Vocabulário de topo observado (E2-V, E2-V2 C1) ou documentado; o resto é contado. */
const KNOWN_TOP_LEVEL = new Set([
  ...['session_id', 'chat', 'function_calls', 'call_status', 'error_message', 'duration'],
  ...['ts', 'call_metrics', 'call_metrics/call_end_ts', 'call_metrics/utterance_latency'],
  ...['metadata', 'call_id', 'agent_id', 'agent_config', 'cost_breakdown', 'chars_used'],
  ...['voip', 'recording', 'call_analysis', 'carrier_call_log', 'campaign_id'],
]);

/** Chaves de topo fora do vocabulário: contadas (diagnóstico), nunca descartadas em silêncio. */
export function countUnknownTopLevelKeys(body: Record<string, unknown>): number {
  return Object.keys(body).filter((key) => !KNOWN_TOP_LEVEL.has(key)).length;
}
