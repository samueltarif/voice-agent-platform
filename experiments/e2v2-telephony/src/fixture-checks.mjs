/**
 * E2-V2 / B2-0 — verificações LOCAIS de uma fixture contra o relatório bruto,
 * sem imprimir nenhum valor (só caminhos com chaves SEGURAS, tipos, contagens
 * e veredito). Chave segura = chave conhecida ou substituto; qualquer outra é
 * impressa como `<?>` — inclusive nos caminhos do bruto.
 * 1. assinatura estrutural da análise da VAP — IGUAL no bruto e na fixture;
 * 2. assinatura de argumentos `chat.tool_calls` × `function_calls` (chaves
 *    conhecidas pelo nome, desconhecidas pela posição; lado, tipos, igualdade,
 *    nome igual) — o que explica um `FUNCTION_CALLS_MISMATCH`; IGUAL;
 * 3. vazamento: nenhum valor que o bruto tenha em CONTEXTO SENSÍVEL reaparece
 *    idêntico na fixture (por menor que seja: inteiro, símbolo, código curto,
 *    valor estrutural); nenhuma CHAVE ou TEXTO do bruto (≥ 4 caracteres, fora da lista
 *    mantida) nem número longo do bruto reaparece em chaves ou valores da
 *    fixture, inclusive dentro de JSON serializado;
 * 4. padrões sensíveis em chaves e valores da fixture (inclusive em JSON);
 * 5. lista permitida (falha fechada): toda chave deve ser conhecida ou
 *    substituto; toda string, valor mantido ou substituto; todo número,
 *    inteiro pequeno, número sob chave numérica conhecida, época deslocada
 *    sob chave de época ou substituto sintético. Qualquer estrutura fora
 *    disso — cuja sanitização não se pode garantir — reprova.
 */
import {
  ALIAS,
  ALIAS_SPAN,
  BASE_S,
  EPOCH_KEYS,
  INT_ALIAS_BASE,
  KNOWN_KEYS,
  MAX_PRESERVED_NUMBER,
  NUMERIC_KEYS,
  childSensitive,
  isPreservedString,
} from './anonymizer.mjs';

const isObject = (value) => typeof value === 'object' && value !== null;
const typeOf = (value) => (Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value);
const has = (object, key) => isObject(object) && Object.hasOwn(object, key);
const parseArgs = (text) => {
  try {
    return typeof text === 'string' ? JSON.parse(text) : text;
  } catch {
    return '[INVALID_JSON]';
  }
};
const jsonContainer = (text) => {
  const trimmed = text.trim();
  if (!(trimmed.startsWith('{') || trimmed.startsWith('['))) return undefined;
  const parsed = parseArgs(trimmed);
  return isObject(parsed) ? parsed : undefined;
};
/** Chave impressa num caminho: só se conhecida ou substituto. */
export const safeKey = (key) => (KNOWN_KEYS.has(key) || ALIAS.test(key) ? key : '<?>');

/**
 * Percorre chaves e folhas, entrando em JSON serializado. `onKey(key, path)`
 * e `onLeaf(value, path, key)`; caminhos só com chaves seguras.
 */
export function traverse(value, onLeaf, onKey = () => {}, path = '$', key = '') {
  if (Array.isArray(value)) {
    value.forEach((item, i) => traverse(item, onLeaf, onKey, `${path}[${i}]`, key));
  } else if (isObject(value)) {
    for (const [k, v] of Object.entries(value)) {
      const inner = `${path}.${safeKey(k)}`;
      onKey(k, inner);
      traverse(v, onLeaf, onKey, inner, k);
    }
  } else if (typeof value === 'string' && jsonContainer(value)) {
    traverse(jsonContainer(value), onLeaf, onKey, `${path}<json>`, key);
  } else onLeaf(value, path, key);
}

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

/** Assinatura dos argumentos por posição, sem valores nem chaves desconhecidas. */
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
    // Ordem de aparição (o anonimizador preserva a ordem e é injetivo nas chaves).
    const keys = [...new Set([...Object.keys(args), ...Object.keys(params)])];
    pairs.push({
      present: [Boolean(a), Boolean(b)],
      name: a?.name === b?.name ? (knownTools.has(a?.name) ? a.name : 'IGUAL') : 'DIFERENTE',
      argsType: typeOf(a?.args),
      keys: keys.map((key, position) => {
        const inArgs = has(args, key);
        const inParams = has(params, key);
        return {
          key: KNOWN_KEYS.has(key) ? key : `?${position}`,
          side: inArgs && inParams ? 'ambos' : inArgs ? 'chat' : 'function_calls',
          types: [
            inArgs ? typeOf(args[key]) : 'ausente',
            inParams ? typeOf(params[key]) : 'ausente',
          ],
          equal:
            inArgs && inParams ? JSON.stringify(args[key]) === JSON.stringify(params[key]) : false,
        };
      }),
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

// Chaves das assinaturas são campos do próprio verificador (e tipos de entrada já sanitizados).
const SIGNATURE_KEY = /^[\w:*?/-]{1,40}$/;

/** Caminhos (sem valores) em que as assinaturas divergem. */
export function diffPaths(a, b, path = '$', out = []) {
  if (isObject(a) && isObject(b)) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)]))
      diffPaths(a[key], b[key], `${path}.${SIGNATURE_KEY.test(key) ? key : '<?>'}`, out);
  } else if (JSON.stringify(a) !== JSON.stringify(b)) out.push(path);
  return out;
}

/** Todas as strings (chaves e valores) e números de um valor, entrando em JSON. */
function collect(value) {
  const strings = [];
  const numbers = new Set();
  traverse(
    value,
    (leaf) => {
      if (typeof leaf === 'string') strings.push(leaf);
      else if (typeof leaf === 'number') numbers.add(leaf);
    },
    (key) => strings.push(key),
  );
  return { strings, numbers };
}

// Texto do bruto examinado por SUBSTRING (≥ 4 caracteres, fora da lista mantida). Texto do bruto com
// cara de substituto NÃO é isento (ponto cego AGY-15): é examinado por igualdade exata, porque o
// anonimizador nunca emite um substituto igual a um valor do bruto.
const sensitiveText = (text) => text.length >= 4 && !isPreservedString(text) && !ALIAS.test(text);
const aliasLikeRaw = (text) => ALIAS.test(text) || /^(txt|id|redigido|num|chave)-\d+x*$/.test(text);

/**
 * Valores (strings não vazias e números) que o bruto tem em CONTEXTO SENSÍVEL,
 * com o caminho seguro da ocorrência. Mesmo percurso do anonimizador: JSON em
 * string só é aberto fora de contexto sensível. Strings vazias e booleanos não contam.
 */
function sensitiveRawValues(raw) {
  const found = [];
  const visit = (value, sensitive, path, key) => {
    if (Array.isArray(value))
      value.forEach((item, i) => visit(item, sensitive, `${path}[${i}]`, key));
    else if (isObject(value)) {
      for (const [k, v] of Object.entries(value))
        visit(v, childSensitive(key, k, v, sensitive), `${path}.${safeKey(k)}`, k);
    } else if (typeof value === 'string') {
      const parsed = sensitive ? undefined : jsonContainer(value);
      if (parsed) visit(parsed, false, `${path}<json>`, key);
      else if (sensitive && value !== '') found.push({ value, path });
    } else if (typeof value === 'number' && sensitive) found.push({ value, path });
  };
  visit(raw, false, '$', '');
  return found;
}

/**
 * Chaves e textos do bruto (≥ 4 caracteres, fora da lista mantida) e números
 * longos do bruto que reaparecem em CHAVES ou VALORES da fixture (inclusive
 * em JSON serializado). Devolve só caminhos do BRUTO, com chaves seguras.
 */
export function leakPaths(raw, fixture, allowed = undefined) {
  void allowed;
  const target = collect(typeof fixture === 'string' ? JSON.parse(fixture) : fixture);
  // O vocabulário fixo (lista mantida) não é conteúdo do bruto: só o resto é examinado.
  target.strings = target.strings.filter((text) => !isPreservedString(text));
  const fixtureNumbersAsText = [...target.numbers].map(String);
  const appears = (text) =>
    target.strings.some((leaf) => leaf.includes(text)) ||
    (/^\d{8,}$/.test(text) && fixtureNumbersAsText.includes(text));
  const exact = new Set(target.strings);
  const leaked = (text) =>
    (sensitiveText(text) && appears(text)) || (aliasLikeRaw(text) && exact.has(text));
  const found = [];
  // Valor sensível do bruto que permanece IDÊNTICO em qualquer valor da fixture — inclusive
  // inteiros pequenos, símbolos, códigos curtos e valores estruturais (o contexto sensível prevalece).
  // Toda folha da fixture, inclusive a string JSON inteira E as folhas dentro dela.
  const fixtureValues = new Set();
  const addAll = (value) => {
    if (Array.isArray(value)) value.forEach(addAll);
    else if (isObject(value)) Object.values(value).forEach(addAll);
    else {
      fixtureValues.add(`${typeof value}:${value}`);
      const parsed = typeof value === 'string' ? jsonContainer(value) : undefined;
      if (parsed) addAll(parsed);
    }
  };
  addAll(typeof fixture === 'string' ? JSON.parse(fixture) : fixture);
  for (const { value, path } of sensitiveRawValues(raw))
    if (fixtureValues.has(`${typeof value}:${value}`)) found.push(`${path}<sensivel>`);
  traverse(
    raw,
    (value, path) => {
      if (typeof value === 'string') {
        const text = value.trim();
        if (leaked(text)) found.push(path);
      } else if (typeof value === 'number' && Math.abs(value) >= MAX_PRESERVED_NUMBER) {
        if (target.numbers.has(value) || target.strings.some((s) => s.includes(String(value))))
          found.push(path);
      }
    },
    (key, path) => {
      if (leaked(key)) found.push(`${path}<chave>`);
    },
  );
  return found;
}

const PATTERNS = {
  URL: /[a-z][a-z0-9+.-]*:\/\//i,
  EMAIL: /[^\s@]+@[^\s@]+\.[^\s@]+/,
  DIGITOS_LONGOS: /(?:\d[\s().-]?){8,}/,
  CALL_SID: /\bCA[0-9a-f]{32}\b/,
  UUID: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i,
  TOKEN: /\b[A-Za-z0-9_-]{24,}\b/,
  CREDENCIAL_HTTP: /\b(Basic|Bearer)\s+[A-Za-z0-9+/=._~-]{6,}/i,
  CHAVE_PRIVADA: /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
};

/** Texto e, se houver codificação de URL, também a forma decodificada (AGY-15). */
function forms(text) {
  if (!/%[0-9a-f]{2}/i.test(text)) return [text];
  try {
    return [text, decodeURIComponent(text)];
  } catch {
    return [text];
  }
}

/** Padrões sensíveis em chaves e valores da fixture (caminho + tipo de achado). */
export function patternFindings(fixture) {
  const findings = [];
  const scan = (text, path) => {
    if (typeof text !== 'string' || ALIAS.test(text) || isPreservedString(text)) return;
    for (const [kind, re] of Object.entries(PATTERNS))
      if (forms(text).some((form) => re.test(form))) findings.push({ path, kind });
  };
  traverse(fixture, scan, (key, path) => scan(key, `${path}<chave>`));
  return findings;
}

/** Strings (valores e chaves) da fixture fora da lista permitida (só caminhos). */
export function unexpectedStrings(fixture, allowed = undefined) {
  void allowed;
  const found = [];
  traverse(
    fixture,
    (value, path) => {
      if (typeof value === 'string' && !(isPreservedString(value) || ALIAS.test(value)))
        found.push(path);
    },
    (key, path) => {
      if (!(KNOWN_KEYS.has(key) || ALIAS.test(key))) found.push(`${path}<chave>`);
    },
  );
  return found;
}

const isEpochShifted = (n) =>
  (n >= BASE_S && n < BASE_S + 315_576_000) ||
  (n >= BASE_S * 1000 && n < (BASE_S + 315_576_000) * 1000);
const isNumberAlias = (n) =>
  (Number.isInteger(n) &&
    Math.abs(n) > INT_ALIAS_BASE &&
    Math.abs(n) < INT_ALIAS_BASE + ALIAS_SPAN) ||
  (!Number.isInteger(n) && Math.abs(n) < ALIAS_SPAN && Math.abs(n) % 1 === 0.5);

/** Números da fixture fora das categorias permitidas (só caminhos). */
export function unexpectedNumbers(fixture) {
  const found = [];
  traverse(fixture, (value, path, key) => {
    if (typeof value !== 'number') return;
    const ok =
      (Number.isInteger(value) && Math.abs(value) < 1000) ||
      (NUMERIC_KEYS.has(key) && Math.abs(value) < MAX_PRESERVED_NUMBER) ||
      (EPOCH_KEYS.has(key) && isEpochShifted(value)) ||
      isNumberAlias(value);
    if (!ok) found.push(path);
  });
  return found;
}
