import type { ObservedToolCall } from './millis-session-report-entries.js';
import { canonicalJson } from './millis-session-report-canonical.js';
import type { MillisFunctionCall, MillisSessionReport } from './millis-session-report-parse.js';

export { canonicalJson } from './millis-session-report-canonical.js';

/**
 * E2-V / DEC-077 — conferência cruzada `chat.tool_calls` × `function_calls`.
 * As duas listas vêm do mesmo relatório; divergência (quantidade, ordem, nome,
 * argumentos) ou `session_id` injetado diferente da sessão do relatório ⇒ a
 * ordem do histórico não é tratada como prova (`UNKNOWN`).
 *
 * Única diferença COMPROVADAMENTE irrelevante: o `session_id` injetado pela
 * Millis nos `params` (observado na amostra da E2-V), quando igual à sessão do
 * relatório. Nada mais é normalizado.
 *
 * B2-0/B2-1: a divergência agora é CLASSIFICADA (sem valores) para o
 * diagnóstico; a classificação não altera a decisão — qualquer categoria
 * mantém `FUNCTION_CALLS_MISMATCH` e a ordem `UNKNOWN`. Equivalências de
 * representação demonstráveis (ordem das chaves, espaços e escapes no JSON
 * dos argumentos) já são iguais na forma canônica; tipos diferentes
 * (ex.: `"2"` × `2`) NÃO são tratados como equivalentes.
 */

export const FUNCTION_CALL_DIVERGENCES = [
  'COUNT_DIFFERS',
  'NAME_DIFFERS',
  'ORDER_DIFFERS',
  'DUPLICATE_CALL',
  'EXTRA_PARAMS',
  'MISSING_PARAMS',
  'ARG_TYPE_DIFFERS',
  'ARG_VALUE_DIFFERS',
  'ARGS_UNCOMPARABLE',
] as const;
export type FunctionCallDivergence = (typeof FUNCTION_CALL_DIVERGENCES)[number];

const INJECTED_SESSION_KEY = 'session_id';
function withoutInjectedSession(
  params: Readonly<Record<string, unknown>>,
  chatArgs: Readonly<Record<string, unknown>> | null,
): Record<string, unknown> {
  if (chatArgs && INJECTED_SESSION_KEY in chatArgs) return { ...params };
  const { [INJECTED_SESSION_KEY]: _injected, ...rest } = params;
  return rest;
}

const jsonType = (value: unknown): string =>
  value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;

function compareValue(chatValue: unknown, paramValue: unknown): FunctionCallDivergence | null {
  const [a, b] = [canonicalJson(chatValue), canonicalJson(paramValue)];
  if (a === null || b === null) return 'ARGS_UNCOMPARABLE';
  if (a === b) return null;
  return jsonType(chatValue) === jsonType(paramValue) ? 'ARG_VALUE_DIFFERS' : 'ARG_TYPE_DIFFERS';
}

/** Categorias da diferença entre os argumentos de UM par (vazio = iguais). */
export function compareArguments(
  chatArgs: Readonly<Record<string, unknown>> | null,
  params: Readonly<Record<string, unknown>>,
): FunctionCallDivergence[] {
  if (!chatArgs) return ['ARGS_UNCOMPARABLE'];
  const found = new Set<FunctionCallDivergence>();
  if (Object.keys(params).some((key) => !(key in chatArgs))) found.add('EXTRA_PARAMS');
  for (const key of Object.keys(chatArgs)) {
    const category = key in params ? compareValue(chatArgs[key], params[key]) : 'MISSING_PARAMS';
    if (category) found.add(category);
  }
  return [...found];
}

const signature = (name: string, args: unknown): string | null => {
  const canonical = canonicalJson(args);
  return canonical === null ? null : `${name}\u0000${canonical}`;
};

function sameMultiset(a: readonly (string | null)[], b: readonly (string | null)[]): boolean {
  if (a.length !== b.length || a.includes(null) || b.includes(null)) return false;
  return [...a].sort().join('\u0001') === [...b].sort().join('\u0001');
}

const hasDuplicates = (items: readonly (string | null)[]) =>
  new Set(items.filter((item) => item !== null)).size <
  items.filter((item) => item !== null).length;

interface PairComparison {
  readonly found: Set<FunctionCallDivergence>;
  readonly executed: (string | null)[];
  readonly observed: (string | null)[];
}

interface PairInput {
  readonly report: MillisSessionReport;
  readonly executed: readonly MillisFunctionCall[];
  readonly toolCalls: readonly ObservedToolCall[];
  readonly issues: Set<string>;
}

function comparePairs({ report, executed, toolCalls, issues }: PairInput): PairComparison {
  const result: PairComparison = { found: new Set(), executed: [], observed: [] };
  if (executed.length !== toolCalls.length) result.found.add('COUNT_DIFFERS');
  executed.forEach((call, index) => {
    const injected = call.params[INJECTED_SESSION_KEY];
    if (injected !== undefined && injected !== report.sessionId) {
      issues.add('FUNCTION_CALL_SESSION_MISMATCH');
    }
    const observed = toolCalls[index];
    const params = withoutInjectedSession(call.params, observed?.args ?? null);
    result.executed.push(signature(call.name, params));
    if (!observed) return;
    if (observed.name !== call.name) result.found.add('NAME_DIFFERS');
    else for (const category of compareArguments(observed.args, params)) result.found.add(category);
  });
  for (const observed of toolCalls) result.observed.push(signature(observed.name, observed.args));
  return result;
}

const PAIR_CATEGORIES: readonly FunctionCallDivergence[] = [
  'NAME_DIFFERS',
  'ARG_VALUE_DIFFERS',
  'ARG_TYPE_DIFFERS',
  'EXTRA_PARAMS',
  'MISSING_PARAMS',
];

/** Contexto: repetição idêntica numa das listas; mesmas chamadas em outra posição ⇒ ordem. */
function refine({ found, executed, observed }: PairComparison): void {
  if (hasDuplicates(executed) || hasDuplicates(observed)) found.add('DUPLICATE_CALL');
  if (!sameMultiset(executed, observed)) return;
  for (const category of PAIR_CATEGORIES) found.delete(category);
  found.add('ORDER_DIFFERS');
}

/**
 * Compara as duas listas e devolve as categorias encontradas (sem valores).
 * Qualquer categoria ⇒ `FUNCTION_CALLS_MISMATCH` (decisão inalterada).
 */
export function checkFunctionCalls(
  report: MillisSessionReport,
  toolCalls: readonly ObservedToolCall[],
  issues: Set<string>,
): FunctionCallDivergence[] {
  const executed = report.functionCalls;
  if (executed === 'INVALID') {
    issues.add('FUNCTION_CALLS_INVALID');
    return [];
  }
  if (executed === 'ABSENT') {
    if (toolCalls.length > 0) issues.add('FUNCTION_CALLS_ABSENT');
    return [];
  }
  const comparison = comparePairs({ report, executed, toolCalls, issues });
  if (comparison.found.size === 0) return [];
  refine(comparison);
  issues.add('FUNCTION_CALLS_MISMATCH');
  return FUNCTION_CALL_DIVERGENCES.filter((category) => comparison.found.has(category));
}
