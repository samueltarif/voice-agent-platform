/**
 * E2-V2 / B2-0 — anonimização CONTEXTUAL de relatórios pós-chamada reais,
 * para gerar fixtures que preservem a ESTRUTURA relevante ao adaptador da VAP
 * (inclusive `FUNCTION_CALLS_MISMATCH`) sem levar conteúdo real.
 * Executado SÓ no computador do operador (`FIXTURES.md`); nada aqui acessa rede.
 *
 * Regras (revisão de 07/12/2026):
 * - um ÚNICO mapa injetivo por arquivo: valores iguais ⇒ substitutos iguais;
 *   diferentes ⇒ diferentes (preserva as relações de igualdade entre `chat`
 *   e `function_calls`); tipos, ordem, chaves e tamanhos de listas mantidos;
 * - strings mantidas só numa LISTA RESTRITA de valores estruturais (papéis,
 *   `type`, `call_status` conhecidos, nomes de ferramentas conhecidos) ou sem
 *   letra/dígito (silêncio/pontuação, que o adaptador trata como não fala);
 * - `name` NÃO é preservado irrestritamente: só se for nome de ferramenta conhecido;
 * - JSON serializado em string é anonimizado por dentro e reserializado;
 * - chaves sensíveis (credenciais, cabeçalhos, URL, gravação, voip, contato…) e
 *   valores com padrão sensível (URL, e-mail, sequência longa de dígitos,
 *   CallSid, UUID, tokens) viram substitutos redigidos — inclusive em toda a
 *   subárvore de uma chave sensível;
 * - números: mantidos só em chaves estruturais permitidas ou se inteiros
 *   pequenos (|n| < 1000); datas-hora (época) DESLOCADAS por um mesmo valor
 *   (ordem e diferenças preservadas); demais números viram sintéticos;
 * - chaves de mapas dinâmicos (`metadata`, variáveis) também são substituídas.
 */
import { TOOL_NAMES } from './agent-spec.mjs';

const STRUCTURAL = {
  role: new Set(['system', 'user', 'assistant', 'tool', 'function']),
  type: new Set(['function']),
  call_status: new Set(['user-ended', 'agent-ended', 'api-ended', 'timeout', 'error']),
};
const KNOWN_TOOLS = new Set([...Object.keys(TOOL_NAMES), ...Object.values(TOOL_NAMES)]);
const SENSITIVE_KEY =
  /token|secret|passw|authori|auth|cookie|credential|signature|api.?key|private|bearer|header|phone|telefone|email|e-mail|cpf|cnpj|address|endereco|recording|voip|url|uri|webhook|link|^ip$|carrier/i;
const DYNAMIC_MAP_KEY = /^(metadata|variables|extra_prompt_vars|custom_?parameters)$/i;
const ID_KEY = /(^|_)(id|sid)$/i;
export const NUMERIC_KEY =
  /latency|duration|delay|threshold|cost|credit|price|count|chars|index|revision|option|temperature|idle|(^|_)ms$|seconds/i;
const EPOCH_KEY = /(^|_)ts$|timestamp|_at$|(^|_)time$/i;
const SENSITIVE_VALUE = [
  /^[a-z][a-z0-9+.-]*:\/\//i,
  /[^\s@]+@[^\s@]+\.[^\s@]+/,
  /(?:\d[\s().-]?){8,}/,
  /\bCA[0-9a-f]{32}\b/,
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i,
  /\b[A-Za-z0-9_-]{24,}\b/,
];
const EPOCH_S = [946_684_800, 4_102_444_800];
const BASE_S = 1_893_456_000; // 2030-01-01T00:00:00Z

const hasSpeech = (text) => /[\p{L}\p{N}]/u.test(text.normalize('NFKC'));
const isEpoch = (n) =>
  (n >= EPOCH_S[0] && n <= EPOCH_S[1]) || (n >= EPOCH_S[0] * 1000 && n <= EPOCH_S[1] * 1000);

function epochOffset(value, key = '', acc = { min: Infinity }) {
  if (Array.isArray(value)) value.forEach((item) => epochOffset(item, key, acc));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) epochOffset(v, k, acc);
  } else if (typeof value === 'number' && EPOCH_KEY.test(key) && isEpoch(value)) {
    acc.min = Math.min(acc.min, value >= EPOCH_S[0] * 1000 ? value / 1000 : value);
  }
  return Number.isFinite(acc.min) ? BASE_S - Math.floor(acc.min) : 0;
}

/** Valores estruturais mantidos (para a verificação de vazamento). */
export const ALLOWED_STRINGS = new Set([
  ...Object.values(STRUCTURAL).flatMap((set) => [...set]),
  ...KNOWN_TOOLS,
]);
export { KNOWN_TOOLS };

export function createAnonymizer() {
  const strings = new Map();
  const numbers = new Map();
  const counters = {};
  const next = (kind) => (counters[kind] = (counters[kind] ?? 0) + 1);

  function aliasString(value, kind) {
    if (!strings.has(value)) {
      const n = next(kind);
      let alias = `${kind}-${n}`;
      if (value.length > 4000) alias = alias.padEnd(value.length, 'x');
      strings.set(value, alias);
    }
    return strings.get(value);
  }

  function aliasNumber(value) {
    const k = `${typeof value}:${value}`;
    if (!numbers.has(k)) {
      const n = next('number');
      numbers.set(k, Number.isInteger(value) ? Math.sign(value || 1) * (7_000_000 + n) : n + 0.5);
    }
    return numbers.get(k);
  }

  function string(value, key, sensitive) {
    if (!hasSpeech(value)) return value;
    if (!sensitive && STRUCTURAL[key]?.has(value)) return value;
    if (!sensitive && KNOWN_TOOLS.has(value) && /^(name|function|tool)$/.test(key)) return value;
    const trimmed = value.trim();
    if (!sensitive && (trimmed.startsWith('{') || trimmed.startsWith('['))) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object') return JSON.stringify(walk(parsed, key, false));
      } catch {
        // não é JSON: segue como texto
      }
    }
    if (sensitive || SENSITIVE_VALUE.some((re) => re.test(value)))
      return aliasString(value, 'redigido');
    if (ID_KEY.test(key)) return aliasString(value, 'id');
    if (/^\d+$/.test(value)) return value.length <= 3 ? value : aliasString(value, 'num');
    return aliasString(value, 'txt');
  }

  let offset = 0;
  function number(value, key, sensitive) {
    if (EPOCH_KEY.test(key) && isEpoch(value)) {
      return value >= EPOCH_S[0] * 1000 ? value + offset * 1000 : value + offset;
    }
    if (
      !sensitive &&
      (NUMERIC_KEY.test(key) || (Number.isInteger(value) && Math.abs(value) < 1000))
    ) {
      return value;
    }
    return aliasNumber(value);
  }

  function walk(value, key, sensitive) {
    if (Array.isArray(value)) return value.map((item) => walk(item, key, sensitive));
    if (value && typeof value === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(value)) {
        const outKey = DYNAMIC_MAP_KEY.test(key) ? aliasString(k, 'chave') : k;
        out[outKey] = walk(v, k, sensitive || SENSITIVE_KEY.test(k));
      }
      return out;
    }
    if (typeof value === 'string') return string(value, key, sensitive);
    if (typeof value === 'number') return number(value, key, sensitive);
    return value;
  }

  return {
    anonymize(report) {
      offset = epochOffset(report);
      return walk(report, '', false);
    },
    stats: () => ({ ...counters }),
  };
}
