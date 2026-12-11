/**
 * B2-0 — diagnóstico ESTRUTURAL de uma fixture anonimizada (revisão 4), para
 * investigar o `FUNCTION_CALLS_MISMATCH` sem expor conteúdo.
 *
 * Saída permitida (e só ela): quantidades, tipos, presença de chaves do
 * vocabulário conhecido, relações de igualdade (sim/não), categorias de
 * divergência, profundidade, classificações da VAP e o rótulo do caso.
 * Nunca: valores, argumentos, falas, identificadores ou caminhos. A saída é
 * conferida por `assertSafeOutput` (lista fechada de textos) antes de sair.
 *
 * O anonimizador preserva as relações de igualdade (mesmo valor ⇒ mesmo
 * substituto, mesmo tipo JSON), por isso uma divergência que aparece na
 * fixture reproduz a do relatório bruto; o contrário (fixture sem divergência
 * e bruto com divergência) seria indício de perda na anonimização.
 */
import { KNOWN_KEYS } from './anonymizer.mjs';
import { FIXTURE_LABELS } from './local-paths.mjs';
import { maxDepth } from './report-inspect.mjs';

const OUTSIDE_VOCABULARY = '<chave-fora-do-vocabulario>';
const SAFE_KEYS = new Set([...KNOWN_KEYS, 'session_id']);
const safeKey = (key) => (SAFE_KEYS.has(key) ? key : OUTSIDE_VOCABULARY);
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const jsonType = (value) =>
  value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
const MAX_CANONICAL_DEPTH = 32;

function canonical(value, depth = 0) {
  if (depth > MAX_CANONICAL_DEPTH) return null;
  if (Array.isArray(value)) {
    const items = value.map((item) => canonical(item, depth + 1));
    return items.includes(null) ? null : `[${items.join(',')}]`;
  }
  if (isRecord(value)) {
    const parts = Object.keys(value)
      .sort()
      .map((key) => {
        const inner = canonical(value[key], depth + 1);
        return inner === null ? null : `${JSON.stringify(key)}:${inner}`;
      });
    return parts.includes(null) ? null : `{${parts.join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

function parseArgs(raw) {
  if (typeof raw !== 'string') return { state: 'AUSENTE', value: null };
  try {
    const value = JSON.parse(raw);
    return isRecord(value) ? { state: 'OBJETO', value } : { state: 'NAO_OBJETO', value: null };
  } catch {
    return { state: 'JSON_INVALIDO', value: null };
  }
}

function chatToolCalls(chat) {
  const calls = [];
  const results = [];
  for (const message of chat) {
    if (!isRecord(message)) continue;
    if (message.role === 'tool') results.push(message.tool_call_id);
    if (!Array.isArray(message.tool_calls)) continue;
    for (const call of message.tool_calls) {
      const fn = isRecord(call) && isRecord(call.function) ? call.function : {};
      calls.push({ id: call?.id, name: fn.name, args: parseArgs(fn.arguments) });
    }
  }
  return { calls, results };
}

function countBy(items, keyOf) {
  const counts = new Map();
  for (const item of items) counts.set(keyOf(item), (counts.get(keyOf(item)) ?? 0) + 1);
  return counts;
}

function closure({ calls, results }) {
  const ids = calls.map((c) => c.id);
  const idCounts = countBy(ids, (id) => id);
  const resultSet = new Set(results);
  return {
    chamadas: calls.length,
    resultados: results.length,
    semFechamento: ids.filter((id) => !resultSet.has(id)).length,
    resultadosSemPar: results.filter((id) => !ids.includes(id)).length,
    idsDuplicados: [...idCounts.values()].filter((n) => n > 1).length,
    argumentos: Object.fromEntries(countBy(calls, (c) => c.args.state)),
  };
}

function injectedSession(params, sessionId) {
  if (!('session_id' in params)) return 'AUSENTE';
  return params.session_id === sessionId ? 'IGUAL_A_SESSAO' : 'DIFERENTE_DA_SESSAO';
}

function comparePair(index, observed, executed, sessionId) {
  const params = isRecord(executed.params) ? executed.params : {};
  const args = observed.args.value;
  const pair = {
    indice: index,
    mesmoNome: observed.name === executed.name,
    argumentosDoChat: observed.args.state,
    sessionIdInjetado: injectedSession(params, sessionId),
  };
  if (!args) return pair;
  const comparable = { ...params };
  if (!('session_id' in args)) delete comparable.session_id;
  const onlyParams = Object.keys(comparable).filter((k) => !(k in args));
  const onlyChat = Object.keys(args).filter((k) => !(k in comparable));
  const shared = Object.keys(args).filter((k) => k in comparable);
  return {
    ...pair,
    chavesSoNosParams: onlyParams.map(safeKey).sort(),
    chavesSoNoChat: onlyChat.map(safeKey).sort(),
    chavesComuns: shared.map((key) => ({
      chave: safeKey(key),
      tipoNoChat: jsonType(args[key]),
      tipoNosParams: jsonType(comparable[key]),
      igual: canonical(args[key]) !== null && canonical(args[key]) === canonical(comparable[key]),
    })),
  };
}

function functionCallsState(value) {
  if (value === undefined || value === null) return { estado: 'AUSENTE', lista: [] };
  if (!Array.isArray(value)) return { estado: 'INVALIDA', lista: [] };
  return { estado: 'LISTA', lista: value.map((item) => (isRecord(item) ? item : {})) };
}

/** Sequência e multiconjunto (nome + argumentos canônicos), sem expor valores. */
function sequenceRelations(observed, executed) {
  const sig = (name, args) => `${String(name)}\u0000${canonical(args)}`;
  const a = observed.map((c) => sig(c.name, c.args.value));
  const b = executed.map((e) => {
    const params = isRecord(e.params) ? { ...e.params } : {};
    delete params.session_id;
    return sig(e.name, params);
  });
  const names = (list) => list.map((item) => String(item.name));
  return {
    mesmaQuantidade: a.length === b.length,
    mesmaSequenciaDeNomes: names(observed).join('\u0001') === names(executed).join('\u0001'),
    mesmoMulticonjuntoDeNomes:
      [...names(observed)].sort().join('\u0001') === [...names(executed)].sort().join('\u0001'),
    mesmoMulticonjuntoComArgumentos: [...a].sort().join('\u0001') === [...b].sort().join('\u0001'),
  };
}

function conclusion(vap) {
  if (!vap.adaptada)
    return { reproduzMismatch: false, causasNaFixture: [], situacao: 'FIXTURE_EM_QUARENTENA' };
  const reproduz = vap.issues.includes('FUNCTION_CALLS_MISMATCH');
  return {
    reproduzMismatch: reproduz,
    causasNaFixture: vap.divergencias,
    situacao: !reproduz
      ? 'SEM_DIVERGENCIA_NA_FIXTURE'
      : vap.divergencias.length > 0
        ? 'CATEGORIAS_IDENTIFICADAS_NA_FIXTURE'
        : 'DIVERGENCIA_SEM_CATEGORIA',
  };
}

function vapSummary(adapted) {
  if (!adapted) return { adaptada: false, issues: [], divergencias: [] };
  const r = adapted.event.report;
  return {
    adaptada: true,
    integridade: r.integrity,
    ordem: r.ordering,
    motivoFim: r.endReason,
    evidenciaFim: adapted.endStatusEvidence,
    issues: [...adapted.issues],
    divergencias: [...adapted.functionCallDivergences],
    camposDesconhecidos: adapted.unknownFields,
  };
}

/**
 * @param {{ label: string, raw: string, adapt: (raw: string) => unknown }} input
 * `adapt` = adaptador da VAP (injetado; o carregamento do TypeScript é do chamador).
 */
export function diagnoseFixture({ label, raw, adapt }) {
  if (!FIXTURE_LABELS.has(label)) throw new Error('rótulo de caso inválido');
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return assertSafeOutput({ caso: label, json: 'INVALIDO' });
  }
  const chat = Array.isArray(body?.chat) ? body.chat : [];
  const sessionId = body?.session_id;
  const observed = chatToolCalls(chat);
  const executed = functionCallsState(body?.function_calls);
  const vap = vapSummary(adapt(raw));
  return assertSafeOutput({
    caso: label,
    json: 'VALIDO',
    estrutura: {
      profundidadeMaxima: maxDepth(body),
      chavesTopo: Object.keys(isRecord(body) ? body : {}).length,
      chavesTopoForaDoVocabulario: Object.keys(isRecord(body) ? body : {}).filter(
        (k) => !SAFE_KEYS.has(k),
      ).length,
      mensagens: chat.length,
      papeis: Object.fromEntries(
        countBy(chat, (m) =>
          ['user', 'assistant', 'tool', 'system'].includes(m?.role) ? m.role : 'outro',
        ),
      ),
    },
    ferramentasNoChat: closure(observed),
    functionCalls: { estado: executed.estado, quantidade: executed.lista.length },
    relacoes: sequenceRelations(observed.calls, executed.lista),
    pares: executed.lista
      .map((call, index) =>
        observed.calls[index] ? comparePair(index, observed.calls[index], call, sessionId) : null,
      )
      .filter(Boolean),
    vap,
    conclusao: conclusion(vap),
  });
}

/** Textos que a saída pode conter: vocabulário fechado, nada vindo dos valores da fixture. */
const OUTPUT_TEXT = new Set([
  ...SAFE_KEYS,
  ...FIXTURE_LABELS,
  OUTSIDE_VOCABULARY,
  ...[
    'VALIDO',
    'INVALIDO',
    'AUSENTE',
    'INVALIDA',
    'LISTA',
    'OBJETO',
    'NAO_OBJETO',
    'JSON_INVALIDO',
  ],
  ...[
    'IGUAL_A_SESSAO',
    'DIFERENTE_DA_SESSAO',
    'null',
    'array',
    'object',
    'string',
    'number',
    'boolean',
  ],
  ...['user', 'assistant', 'tool', 'system', 'outro'],
  ...['COMPLETE', 'INCOMPLETE', 'TIMELINE', 'UNKNOWN', 'OBSERVED', 'DOCUMENTED_NOT_OBSERVED'],
  ...['UNRECOGNIZED', 'ABSENT', 'COMPLETED', 'LEAD_HANGUP', 'AGENT_ENDED', 'INACTIVITY_TIMEOUT'],
  ...['MAX_DURATION', 'TIMEOUT_UNSPECIFIED', 'ERROR'],
  ...['FIXTURE_EM_QUARENTENA', 'SEM_DIVERGENCIA_NA_FIXTURE', 'CATEGORIAS_IDENTIFICADAS_NA_FIXTURE'],
  'DIVERGENCIA_SEM_CATEGORIA',
]);
const ISSUE_OR_CATEGORY = /^[A-Z][A-Z_]{2,40}$/;

/** Falha fechada: qualquer texto fora da lista (ou fora do padrão das categorias da VAP) aborta. */
export function assertSafeOutput(output) {
  const stack = [output];
  while (stack.length > 0) {
    const node = stack.pop();
    if (typeof node === 'string') {
      if (!OUTPUT_TEXT.has(node) && !ISSUE_OR_CATEGORY.test(node)) {
        throw new Error('saída do diagnóstico conteria texto não permitido');
      }
    } else if (Array.isArray(node)) {
      stack.push(...node);
    } else if (node && typeof node === 'object') {
      for (const [key, value] of Object.entries(node)) {
        if (!/^[A-Za-z]{1,40}$/.test(key) && !OUTPUT_TEXT.has(key)) {
          throw new Error('saída do diagnóstico conteria chave não permitida');
        }
        stack.push(value);
      }
    }
  }
  return output;
}
