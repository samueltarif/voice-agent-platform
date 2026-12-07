/**
 * E2-V2 / B2-0 — verificações LOCAIS de uma fixture contra o relatório bruto,
 * sem imprimir nenhum valor (só caminhos, tipos, contagens e veredito):
 * 1. assinatura estrutural da análise da VAP (integridade, ordem, ocorrências,
 *    fim, duração, contagens, inspeção) — precisa ser IGUAL no bruto e na fixture;
 * 2. assinatura de argumentos `chat.tool_calls` × `function_calls` (chaves,
 *    tipos, igualdade por chave, chaves só de um lado, nome igual) — o que
 *    explica um `FUNCTION_CALLS_MISMATCH`; precisa ser IGUAL;
 * 3. vazamento: nenhum texto do bruto (≥ 4 caracteres, fora da lista
 *    estrutural) nem número longo do bruto pode aparecer na fixture;
 * 4. varredura de padrões sensíveis nas strings da fixture;
 * 5. lista permitida: toda string da fixture deve ser valor estrutural
 *    permitido, substituto sintético, texto sem letra/dígito, até 3 dígitos
 *    ou JSON cujas folhas obedeçam à mesma regra — qualquer outra reprova.
 */
import { NUMERIC_KEY } from './anonymizer.mjs';

const isObject = (value) => typeof value === 'object' && value !== null;
const typeOf = (value) => (Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value);
const parseArgs = (text) => {
  try {
    return typeof text === 'string' ? JSON.parse(text) : text;
  } catch {
    return '[INVALID_JSON]';
  }
};

function chatToolCalls(report) {
  const calls = [];
  for (const message of Array.isArray(report?.chat) ? report.chat : []) {
    for (const call of Array.isArray(message?.tool_calls) ? message.tool_calls : []) {
      calls.push({
        name: call?.function?.name ?? call?.name,
        args: parseArgs(call?.function?.arguments ?? call?.arguments),
      });
    }
  }
  return calls;
}

/** Assinatura dos argumentos por posição, sem valores. */
export function argumentSignature(report, knownTools) {
  const chat = chatToolCalls(report);
  const executed = Array.isArray(report?.function_calls) ? report.function_calls : [];
  const length = Math.max(chat.length, executed.length);
  const pairs = [];
  for (let i = 0; i < length; i += 1) {
    const a = chat[i];
    const b = executed[i];
    const args = isObject(a?.args) ? a.args : {};
    const params = isObject(b?.params) ? b.params : {};
    const keys = [...new Set([...Object.keys(args), ...Object.keys(params)])].sort();
    pairs.push({
      present: [Boolean(a), Boolean(b)],
      name: a?.name === b?.name ? (knownTools.has(a?.name) ? a.name : 'IGUAL') : 'DIFERENTE',
      argsType: typeOf(a?.args),
      keys: keys.map((key) => ({
        key,
        side: key in args && key in params ? 'ambos' : key in args ? 'chat' : 'function_calls',
        types: [typeOf(args[key]), typeOf(params[key])],
        equal: JSON.stringify(args[key]) === JSON.stringify(params[key]),
      })),
    });
  }
  return { chatCalls: chat.length, functionCalls: executed.length, pairs };
}

/** Assinatura estrutural da análise (`analyzeWithVap`), sem falas. */
export function analysisSignature(analysis, knownTools) {
  const vap = analysis.vap ?? {};
  const entries = Object.fromEntries(
    Object.entries(vap.entries ?? {}).map(([k, v]) => {
      const tool = k.startsWith('TOOL_CALL:') ? k.slice(10) : null;
      return [tool && !knownTools.has(tool) ? 'TOOL_CALL:*' : k, v];
    }),
  );
  const i = analysis.inspection ?? {};
  return {
    adapted: vap.adapted,
    integrity: vap.integrity,
    ordering: vap.ordering,
    issues: [...(vap.issues ?? [])].sort(),
    endReason: vap.endReason,
    durationSeconds: vap.durationSeconds,
    entries,
    inspection: {
      maxDepth: i.maxDepth,
      chatLength: i.chatLength,
      roles: i.roles,
      functionCalls: i.functionCalls,
      uninspected: i.uninspectedPaths?.length,
      textual: i.textualPaths?.length,
      topLevelKeys: i.topLevelKeys,
      unknownTopLevelKeys: i.unknownTopLevelKeys,
      callStatus: i.callStatus,
    },
    depthRule: analysis.depthRule?.conservativeIntegrity,
  };
}

/** Caminhos (sem valores) em que as assinaturas divergem. */
export function diffPaths(a, b, path = '$', out = []) {
  if (isObject(a) && isObject(b)) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)]))
      diffPaths(a[key], b[key], `${path}.${key}`, out);
  } else if (JSON.stringify(a) !== JSON.stringify(b)) out.push(path);
  return out;
}

function leaves(value, path, visit) {
  if (Array.isArray(value)) value.forEach((item, i) => leaves(item, `${path}[${i}]`, visit));
  else if (isObject(value))
    Object.entries(value).forEach(([k, v]) => leaves(v, `${path}.${k}`, visit));
  else visit(value, path);
}

/** Folhas (strings, inclusive dentro de JSON serializado, e números) de um valor. */
function leafValues(value) {
  const strings = [];
  const numbers = new Set();
  const visit = (leaf) => {
    if (typeof leaf === 'string') {
      const text = leaf.trim();
      if ((text.startsWith('{') || text.startsWith('[')) && isObject(parseArgs(text))) {
        leaves(parseArgs(text), '', visit);
      } else strings.push(leaf);
    } else if (typeof leaf === 'number') numbers.add(leaf);
  };
  leaves(value, '', visit);
  return { strings, numbers };
}

/**
 * Textos (≥ 4 caracteres, fora da lista estrutural) e números longos do bruto
 * que reaparecem nos VALORES da fixture (não nas chaves, que são estruturais e
 * preservadas de propósito). Devolve só caminhos do BRUTO.
 */
export function leakPaths(raw, fixture, allowed) {
  const target = leafValues(typeof fixture === 'string' ? JSON.parse(fixture) : fixture);
  const found = [];
  const visit = (value, path) => {
    if (typeof value === 'string') {
      const text = value.trim();
      if ((text.startsWith('{') || text.startsWith('[')) && isObject(parseArgs(text))) {
        leaves(parseArgs(text), `${path}<json>`, visit);
        return;
      }
      if (
        text.length >= 4 &&
        /[\p{L}\p{N}]/u.test(text) &&
        !allowed.has(text) &&
        target.strings.some((leaf) => leaf.includes(text))
      ) {
        found.push(path);
      }
    } else if (typeof value === 'number' && Math.abs(value) >= 10_000_000) {
      const key = path
        .split('.')
        .pop()
        .replace(/\[\d+\]$/, '');
      if (!NUMERIC_KEY.test(key) && target.numbers.has(value)) found.push(path);
    }
  };
  leaves(raw, '$', visit);
  return found;
}

const PATTERNS = {
  URL: /[a-z][a-z0-9+.-]*:\/\//i,
  EMAIL: /[^\s@]+@[^\s@]+\.[^\s@]+/,
  DIGITOS_LONGOS: /(?:\d[\s().-]?){8,}/,
  CALL_SID: /\bCA[0-9a-f]{32}\b/,
  UUID: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i,
  TOKEN: /\b[A-Za-z0-9_-]{24,}\b/,
};

/** Padrões sensíveis nas strings da fixture (caminho + tipo de achado). */
export function patternFindings(fixture) {
  const findings = [];
  leaves(fixture, '$', (value, path) => {
    if (typeof value !== 'string') return;
    for (const [kind, re] of Object.entries(PATTERNS)) {
      if (/^(txt|id|redigido|num|chave)-\d+x*$/.test(value)) continue;
      if (re.test(value)) findings.push({ path, kind });
    }
  });
  return findings;
}

const ALIAS = /^(txt|id|redigido|num|chave)-\d+x*$/;

/** Strings da fixture fora da lista permitida (devolve só caminhos). */
export function unexpectedStrings(fixture, allowed) {
  const found = [];
  const visit = (value, path) => {
    if (typeof value !== 'string') return;
    const text = value.trim();
    if ((text.startsWith('{') || text.startsWith('[')) && isObject(parseArgs(text))) {
      leaves(parseArgs(text), `${path}<json>`, visit);
      return;
    }
    const ok =
      allowed.has(value) ||
      ALIAS.test(value) ||
      !/[\p{L}\p{N}]/u.test(value.normalize('NFKC')) ||
      /^\d{1,3}$/.test(value);
    if (!ok) found.push(path);
  };
  leaves(fixture, '$', visit);
  return found;
}
