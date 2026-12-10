/**
 * E2-V2 / B2-0 — anonimização CONTEXTUAL de relatórios pós-chamada reais,
 * para gerar fixtures que preservem a ESTRUTURA relevante ao adaptador da VAP
 * (inclusive `FUNCTION_CALLS_MISMATCH`) sem levar conteúdo real.
 * Executado SÓ no computador do operador (`FIXTURES.md`); nada aqui acessa rede.
 *
 * Regras (revisão 2 de 07/12/2026 — falha fechada):
 * - TRATAMENTO GLOBAL POR VALOR: a decisão (manter, deslocar ou substituir) é
 *   tomada UMA vez por valor, numa pré-passagem sobre o relatório inteiro, e
 *   aplicada igual em qualquer contexto (chave ou valor, sensível ou não);
 * - um ÚNICO mapa injetivo por arquivo, com verificação explícita: duas
 *   origens diferentes nunca produzem a mesma saída, e nenhum substituto
 *   coincide com valor mantido nem com qualquer valor do bruto (senão, erro);
 * - CHAVES: mantidas só se estiverem na lista fechada `KNOWN_KEYS` (formato
 *   observado da Millis + argumentos das ferramentas); qualquer outra chave —
 *   inclusive dentro de subárvores sensíveis e mapas dinâmicos — vira
 *   `chave-N` (ordem preservada). Propriedades criadas com `defineProperty`
 *   (uma chave `__proto__` não altera o protótipo);
 * - CONTEXTO SENSÍVEL PREVALECE (revisão 3): um valor que aparece em contexto
 *   sensível em qualquer ponto é substituído em TODO o arquivo, mesmo que fosse
 *   valor estrutural, símbolo, código curto ou inteiro pequeno (só a string
 *   vazia é mantida); chaves estruturais conhecidas continuam mantidas;
 * - STRINGS mantidas (fora de contexto sensível) só se: valor estrutural
 *   conhecido, nome de ferramenta ou de chave conhecido, sem letra/dígito, ou
 *   até 3 dígitos;
 *   JSON serializado (objeto/lista) é anonimizado por dentro e reserializado,
 *   salvo se aparecer em contexto sensível (aí é substituído inteiro);
 * - NÚMEROS (fora de contexto sensível): inteiros |n| < 1000 mantidos; datas-hora (época) sob chave de
 *   época conhecida DESLOCADAS por um mesmo valor; números sob chave numérica
 *   conhecida (correspondência EXATA, `NUMERIC_KEYS`) mantidos se |n| < 10^7;
 *   qualquer ocorrência em contexto sensível ⇒ substituído em todo o arquivo;
 *   demais ⇒ sintéticos do mesmo tipo (inteiro/fracionário);
 * - profundidade acima de `MAX_DEPTH` ⇒ erro (nada é gerado);
 * - revisão 4 (10/12/2026, AGY-15): `metadata`, dados de contato/empresa,
 *   `name` que não é ferramenta e argumentos de ferramenta não estruturais são
 *   contexto sensível (`childSensitive`, regra única com a verificação);
 *   fracionários negativos mantêm o sinal; substitutos com no máximo 6 dígitos.
 */
import { TOOL_NAMES } from './agent-spec.mjs';

const STRUCTURAL_VALUES = [
  ...['system', 'user', 'assistant', 'tool', 'function'],
  ...['user-ended', 'agent-ended', 'api-ended', 'timeout', 'error'],
];
export const KNOWN_TOOLS = new Set([...Object.keys(TOOL_NAMES), ...Object.values(TOOL_NAMES)]);

/** Chaves do formato observado (amostra E2-V, inspeção E2-V2, adaptador da VAP, ferramentas). */
export const KNOWN_KEYS = new Set([
  // nível superior do relatório
  ...['agent_config', 'agent_id', 'call_analysis', 'call_id', 'call_metrics', 'campaign_id'],
  ...['call_metrics/call_end_ts', 'call_metrics/utterance_latency', 'call_status'],
  ...['carrier_call_log', 'chars_used', 'chat', 'cost_breakdown', 'duration', 'error_message'],
  ...['function_calls', 'metadata', 'recording', 'session_id', 'ts', 'voip'],
  // histórico e chamadas de ferramenta
  ...['role', 'content', 'text', 'name', 'id', 'type', 'tool_calls', 'tool_call_id'],
  ...['function', 'arguments', 'params', 'result'],
  // configuração do agente (amostra)
  ...['agent_terminate_call', 'allowed', 'app_functions', 'auto_fill_responses', 'call_settings'],
  ...['call_transfer', 'custom_llm_websocket', 'custom_vocabulary', 'dtmf_dial', 'enabled'],
  ...['extra_prompt_webhook', 'first_message', 'first_messsage', 'flow', 'history_settings'],
  ...['idle_time', 'inactivity_handling', 'instruction', 'instructions', 'interruption'],
  ...['keep_interruption_message', 'knowledge_base', 'language', 'llm', 'max_duration'],
  ...['max_idle', 'memory', 'message', 'messages', 'millis_functions', 'model', 'privacy_settings'],
  ...['prompt', 'provider', 'response_delay', 'run_after_call', 'session_data_webhook'],
  ...['session_timeout', 'settings', 'speech_to_text', 'started_at', 'status', 'switch_language'],
  ...['temperature', 'timezone', 'tools', 'user_start_first', 'vad_threshold', 'voice', 'voice_id'],
  ...['voicemail', 'generic_delay', 'response_gap_threshold', 'include_metadata'],
  // custos e métricas
  ...['credit', 'count', 'sum', 'min', 'max', 'avg', 'prompt_tokens', 'completion_tokens'],
  // argumentos das ferramentas do experimento
  ...['company', 'phone', 'email', 'productsOfInterest', 'need', 'day', 'listRevision'],
  ...['option', 'leadConfirmation', 'leadPhrase'],
]);

/** Chaves cujos números são mantidos (correspondência exata). */
export const NUMERIC_KEYS = new Set([
  ...['duration', 'chars_used', 'call_metrics/utterance_latency', 'idle_time', 'temperature'],
  ...['max_duration', 'max_idle', 'session_timeout', 'vad_threshold', 'generic_delay'],
  ...['response_gap_threshold', 'credit', 'count', 'sum', 'min', 'max', 'avg'],
  ...['prompt_tokens', 'completion_tokens', 'listRevision', 'option'],
]);
/** Chaves de data-hora (época) deslocadas (correspondência exata). */
export const EPOCH_KEYS = new Set(['ts', 'call_metrics/call_end_ts', 'started_at']);

/** Forma exata dos substitutos gerados (contador de até 6 dígitos; preenchimento `x`). */
export const ALIAS = /^(txt|id|redigido|num|chave)-\d{1,6}x*$/;
export const MAX_ALIAS_COUNTER = 999_999;
export const PRESERVED_STRINGS = new Set([...STRUCTURAL_VALUES, ...KNOWN_TOOLS, ...KNOWN_KEYS]);
/** Compatibilidade: valores mantidos (para as verificações). */
export const ALLOWED_STRINGS = PRESERVED_STRINGS;

export const SENSITIVE_KEY =
  /token|secret|passw|authori|auth|cookie|credential|signature|api.?key|private|bearer|header|phone|telefone|email|e-mail|cpf|cnpj|address|endereco|recording|voip|url|uri|webhook|link|^ip$|carrier|metadata|variables|extra_prompt|custom_param|company|empresa|employer|nome|cargo|job.?title|contact/i;
/** Argumentos de ferramenta estruturais (dia, revisão e opção da oferta); os demais são conteúdo sensível. */
export const STRUCTURAL_ARG_KEYS = new Set(['day', 'listRevision', 'option']);
const ARGUMENT_CONTAINERS = new Set(['params', 'arguments']);

/**
 * Sensibilidade de um campo (regra ÚNICA, usada também pela verificação):
 * herdada do pai; chave sensível; argumento de ferramenta não estrutural; ou
 * `name` cujo valor não é nome de ferramenta conhecido (nome de pessoa/empresa).
 */
export function childSensitive(parentKey, key, value, parentSensitive) {
  if (parentSensitive || SENSITIVE_KEY.test(key)) return true;
  if (ARGUMENT_CONTAINERS.has(parentKey) && !STRUCTURAL_ARG_KEYS.has(key)) return true;
  return key === 'name' && !(typeof value === 'string' && KNOWN_TOOLS.has(value));
}
const ID_KEY = /(^|_)(id|sid)$/i;
const SENSITIVE_VALUE = [
  /[a-z][a-z0-9+.-]*:\/\//i,
  /[^\s@]+@[^\s@]+\.[^\s@]+/,
  /(?:\d[\s().-]?){8,}/,
  /\bCA[0-9a-f]{32}\b/,
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i,
  /\b[A-Za-z0-9_-]{24,}\b/,
  /\b(Basic|Bearer)\s+[A-Za-z0-9+/=._~-]{6,}/i,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /%[0-9a-f]{2}/i,
];
export const MAX_DEPTH = 64;
export const MAX_PRESERVED_NUMBER = 10_000_000;
export const INT_ALIAS_BASE = 7_000_000;
export const ALIAS_SPAN = 1_000_000;
const EPOCH_S = [946_684_800, 4_102_444_800];
export const BASE_S = 1_893_456_000; // 2030-01-01T00:00:00Z

const hasSpeech = (text) => /[\p{L}\p{N}]/u.test(text.normalize('NFKC'));
const isEpoch = (n) =>
  (n >= EPOCH_S[0] && n <= EPOCH_S[1]) || (n >= EPOCH_S[0] * 1000 && n <= EPOCH_S[1] * 1000);
const isObject = (value) => typeof value === 'object' && value !== null;
const KIND_RANK = { chave: 0, txt: 1, num: 2, id: 3, redigido: 4 };

/** String mantida? (mesma regra para chave e valor, em qualquer contexto). */
export const isPreservedString = (text) =>
  PRESERVED_STRINGS.has(text) || !hasSpeech(text) || /^\d{1,3}$/.test(text);

function parseJsonContainer(text) {
  const trimmed = text.trim();
  if (!(trimmed.startsWith('{') || trimmed.startsWith('['))) return undefined;
  try {
    const parsed = JSON.parse(trimmed);
    return isObject(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function setOwn(target, key, value) {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

export class AnonymizationError extends Error {}

export function createAnonymizer() {
  let counters = {};

  /** Pré-passagem: classifica CADA valor uma única vez, olhando todas as ocorrências. */
  function survey(report) {
    const strings = new Map(); // valor → { kind, sensitive }
    const numbers = new Map(); // `${tipo}:${n}` → { value, sensitive, epoch, numeric }
    const rawStrings = new Set();
    const rawNumbers = new Set();
    // `sensitive` só vem de ocorrências como VALOR em contexto sensível; chaves têm
    // espaço próprio (conhecidas mantidas, demais substituídas) e só influem no tipo do substituto.
    const noteString = (text, kind, sensitive) => {
      rawStrings.add(text);
      const prev = strings.get(text) ?? { kind: 'chave', sensitive: false };
      const next = { kind: prev.kind, sensitive: prev.sensitive || sensitive };
      if (KIND_RANK[kind] > KIND_RANK[next.kind]) next.kind = kind;
      strings.set(text, next);
    };
    const visit = (value, key, sensitive, depth) => {
      if (depth > MAX_DEPTH) throw new AnonymizationError('estrutura profunda demais');
      if (Array.isArray(value)) {
        for (const item of value) visit(item, key, sensitive, depth + 1);
      } else if (isObject(value)) {
        for (const [k, v] of Object.entries(value)) {
          const inner = childSensitive(key, k, v, sensitive);
          noteString(k, inner ? 'redigido' : 'chave', false);
          visit(v, k, inner, depth + 1);
        }
      } else if (typeof value === 'string') {
        let kind = 'txt';
        if (sensitive || SENSITIVE_VALUE.some((re) => re.test(value))) kind = 'redigido';
        else if (ID_KEY.test(key)) kind = 'id';
        else if (/^\d+$/.test(value)) kind = 'num';
        noteString(value, kind, sensitive);
        const parsed = sensitive ? undefined : parseJsonContainer(value);
        if (parsed) visit(parsed, key, false, depth + 1);
      } else if (typeof value === 'number') {
        rawNumbers.add(value);
        const id = `${Number.isInteger(value) ? 'i' : 'f'}:${value}`;
        const entry = numbers.get(id) ?? { value, sensitive: false, epoch: false, numeric: false };
        entry.sensitive ||= sensitive;
        entry.epoch ||= EPOCH_KEYS.has(key) && isEpoch(value);
        entry.numeric ||= NUMERIC_KEYS.has(key);
        numbers.set(id, entry);
      } else if (!(value === null || typeof value === 'boolean')) {
        throw new AnonymizationError(`tipo não suportado: ${typeof value}`);
      }
    };
    visit(report, '', false, 0);
    return { strings, numbers, rawStrings, rawNumbers };
  }

  return {
    anonymize(report) {
      counters = {};
      const next = (kind) => (counters[kind] = (counters[kind] ?? 0) + 1);
      const { strings, numbers, rawStrings, rawNumbers } = survey(report);

      // Deslocamento das épocas: o menor instante vai para 2030-01-01.
      let minEpoch = Infinity;
      for (const n of numbers.values()) {
        if (n.epoch && !n.sensitive) {
          minEpoch = Math.min(minEpoch, n.value >= EPOCH_S[0] * 1000 ? n.value / 1000 : n.value);
        }
      }
      const offset = Number.isFinite(minEpoch) ? BASE_S - Math.floor(minEpoch) : 0;

      // Injetividade global: cada saída tem uma única origem.
      const owner = new Map();
      const claim = (output, source) => {
        const key = `${typeof output}:${output}`;
        if (owner.has(key) && owner.get(key) !== source)
          throw new AnonymizationError('colisão de substitutos (mapa não injetivo)');
        owner.set(key, source);
        return output;
      };

      const numberOut = new Map();
      const usedNumbers = new Set(rawNumbers);
      let intSeq = 0;
      let floatSeq = 0;
      const freshNumber = (integer, sign) => {
        for (;;) {
          const candidate = sign * (integer ? INT_ALIAS_BASE + ++intSeq : ++floatSeq + 0.5);
          if ((integer ? intSeq : floatSeq) >= ALIAS_SPAN)
            throw new AnonymizationError('substitutos numéricos esgotados');
          if (!usedNumbers.has(candidate) && !owner.has(`number:${candidate}`)) {
            usedNumbers.add(candidate);
            next('number');
            return candidate;
          }
        }
      };
      // Ordem determinística: primeiro os mantidos/deslocados, depois os substituídos.
      const entries = [...numbers.entries()];
      // Contexto sensível PREVALECE sobre toda exceção de preservação (inclusive inteiros pequenos).
      const decide = (n) => {
        if (n.sensitive) return 'alias';
        if (Number.isInteger(n.value) && Math.abs(n.value) < 1000) return 'keep';
        if (n.epoch) return 'shift';
        if (n.numeric && Math.abs(n.value) < MAX_PRESERVED_NUMBER) return 'keep';
        return 'alias';
      };
      for (const [id, n] of entries) {
        const how = decide(n);
        if (how === 'keep') numberOut.set(id, claim(n.value, `n:${id}`));
        if (how === 'shift') {
          const shifted = n.value >= EPOCH_S[0] * 1000 ? n.value + offset * 1000 : n.value + offset;
          numberOut.set(id, claim(shifted, `n:${id}`));
        }
      }
      for (const [id, n] of entries) {
        if (decide(n) !== 'alias') continue;
        const integer = Number.isInteger(n.value);
        numberOut.set(id, claim(freshNumber(integer, Math.sign(n.value) || 1), `n:${id}`));
      }

      // Valores mantidos: só fora de contexto sensível (em todo o arquivo). A única exceção é a
      // string vazia, que não carrega informação. Contexto sensível prevalece sobre valores
      // estruturais, símbolos e códigos curtos.
      const stringOut = new Map();
      for (const [text, info] of strings)
        if (text === '' || (!info.sensitive && isPreservedString(text)))
          stringOut.set(text, claim(text, `s:${text}`));
      const aliasMap = new Map();
      const aliasOf = (text) => {
        if (aliasMap.has(text)) return aliasMap.get(text);
        const { kind } = strings.get(text);
        let alias;
        do {
          const counter = next(kind);
          if (counter > MAX_ALIAS_COUNTER) throw new AnonymizationError('substitutos esgotados');
          alias = `${kind}-${counter}`;
          if (text.length > 4000) alias = alias.padEnd(text.length, 'x');
        } while (rawStrings.has(alias) || owner.has(`string:${alias}`));
        aliasMap.set(text, claim(alias, `s:${text}`));
        return alias;
      };
      /** Chaves: estruturais conhecidas mantidas; qualquer outra substituída. */
      const keyOf = (k) => (KNOWN_KEYS.has(k) ? claim(k, `s:${k}`) : aliasOf(k));

      const walk = (value, key) => {
        if (Array.isArray(value)) return value.map((item) => walk(item, key));
        if (isObject(value)) {
          const out = {};
          for (const [k, v] of Object.entries(value)) setOwn(out, keyOf(k), walk(v, k));
          return out;
        }
        if (typeof value === 'string') return string(value, key);
        if (typeof value === 'number')
          return numberOut.get(`${Number.isInteger(value) ? 'i' : 'f'}:${value}`);
        return value;
      };

      const jsonOut = new Map();
      function string(value, key) {
        if (stringOut.has(value)) return stringOut.get(value);
        const info = strings.get(value);
        const parsed = info.sensitive ? undefined : parseJsonContainer(value);
        if (!parsed) return aliasOf(value);
        if (!jsonOut.has(value)) {
          // Mesmo conteúdo com formatação diferente ⇒ espaço final distinto (JSON válido, saída única).
          let text = JSON.stringify(walk(parsed, key));
          while (owner.has(`string:${text}`) && owner.get(`string:${text}`) !== `s:${value}`)
            text += ' ';
          jsonOut.set(value, claim(text, `s:${value}`));
        }
        return jsonOut.get(value);
      }

      return walk(report, '');
    },
    stats: () => ({ ...counters }),
  };
}
