/**
 * E2-V2 (L1 Qualitec) — validação ESTRUTURADA dos dados de qualificação
 * coletados pela agente, no laboratório (servidor), nunca confiando no
 * modelo. Armazenamento só EXPERIMENTAL e local; nada vai para CRM.
 *
 * Campos: nome, empresa, cargo, telefone, e-mail, produtos de interesse e
 * necessidade. A ferramenta aceita envios parciais e incrementais; cada envio
 * devolve o que foi aceito, o que é inválido (com o motivo) e o que falta,
 * para a agente confirmar só o necessário. Telefone: plano brasileiro
 * (DDD 11–99; celular com 9 dígitos começando por 9, fixo com 8 começando
 * por 2–5). Produtos: categorias do portfólio informado pelo operador.
 */

export const LEAD_FIELDS = Object.freeze([
  'name',
  'company',
  'role',
  'phone',
  'email',
  'productsOfInterest',
  'need',
]);

export const PRODUCT_CATEGORIES = Object.freeze({
  PRESSAO: ['pressao', 'manometro', 'pressostato'],
  TEMPERATURA: ['temperatura', 'termometro', 'termopar', 'pt100', 'termorresistencia'],
  NIVEL: ['nivel'],
  VAZAO: ['vazao', 'medidor de vazao', 'rotametro'],
  TRANSMISSORES_SENSORES: ['transmissor', 'sensor'],
  VALVULAS_CRIOGENICAS: ['criogenic'],
  VALVULAS_INDUSTRIAIS: ['valvula'],
  SERVICOS: ['calibracao', 'manutencao', 'reparo', 'conserto', 'engenharia', 'customiz'],
});

const plain = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
const LETTERS = /^[\p{L}][\p{L}' .-]*$/u;
const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

function textField(value, { min, max, letters = false }) {
  const text = String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  if (text.length < min) return { error: 'TOO_SHORT' };
  if (text.length > max) return { error: 'TOO_LONG' };
  if (letters && !LETTERS.test(text)) return { error: 'INVALID_CHARACTERS' };
  return { value: text };
}

export function normalizeBrazilianPhone(value) {
  let digits = String(value ?? '').replace(/\D/g, '');
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13))
    digits = digits.slice(2);
  if (digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length !== 10 && digits.length !== 11) return { error: 'INVALID_LENGTH' };
  const ddd = Number(digits.slice(0, 2));
  if (ddd < 11 || ddd > 99 || digits[1] === '0') return { error: 'INVALID_DDD' };
  const local = digits.slice(2);
  if (local.length === 9 && local[0] !== '9') return { error: 'INVALID_MOBILE' };
  if (local.length === 8 && !'2345'.includes(local[0])) return { error: 'INVALID_LANDLINE' };
  return { value: `+55${digits}` };
}

export function normalizeEmail(value) {
  const text = String(value ?? '')
    .trim()
    .toLowerCase();
  if (text.length > 120 || !EMAIL.test(text)) return { error: 'INVALID_FORMAT' };
  return { value: text };
}

export function classifyProducts(value) {
  const items = (Array.isArray(value) ? value : String(value ?? '').split(/[,;/]| e /))
    .map((item) => String(item).trim())
    .filter(Boolean);
  if (items.length === 0 || items.length > 10)
    return { error: items.length ? 'TOO_MANY' : 'EMPTY' };
  const categories = new Set();
  for (const item of items) {
    const text = plain(item);
    const found = Object.entries(PRODUCT_CATEGORIES).filter(([, keys]) =>
      keys.some((key) => text.includes(key)),
    );
    if (found.some(([name]) => name === 'VALVULAS_CRIOGENICAS'))
      categories.add('VALVULAS_CRIOGENICAS');
    else for (const [name] of found) categories.add(name);
    if (found.length === 0) categories.add('OUTRO');
  }
  return { value: { mentioned: items, categories: [...categories].sort() } };
}

const VALIDATORS = {
  name: (v) => textField(v, { min: 2, max: 80, letters: true }),
  company: (v) => textField(v, { min: 2, max: 100 }),
  role: (v) => textField(v, { min: 2, max: 60, letters: true }),
  phone: normalizeBrazilianPhone,
  email: normalizeEmail,
  productsOfInterest: classifyProducts,
  need: (v) => textField(v, { min: 3, max: 300 }),
};

/** Aplica um envio (parcial) sobre o que já foi aceito; não apaga campo válido com envio vazio. */
export function mergeLeadData(previous, input) {
  const accepted = { ...(previous ?? {}) };
  const invalid = [];
  for (const field of LEAD_FIELDS) {
    const raw = input?.[field];
    if (raw === undefined || raw === null || String(raw).trim() === '') continue;
    const checked = VALIDATORS[field](raw);
    if (checked.error) invalid.push({ field, reason: checked.error });
    else accepted[field] = checked.value;
  }
  const missing = LEAD_FIELDS.filter((field) => accepted[field] === undefined);
  const ignored = Object.keys(input ?? {}).filter(
    (key) => !LEAD_FIELDS.includes(key) && key !== 'session_id',
  );
  return { accepted, invalid, missing, ignored };
}

/** Versão MASCARADA para a evidência redigida (os valores completos ficam só em `raw/`). */
export function maskLeadData(accepted) {
  const out = {};
  for (const [field, value] of Object.entries(accepted ?? {})) {
    if (field === 'phone') out.phone = `${value.slice(0, 5)}*****${value.slice(-2)}`;
    else if (field === 'email') out.email = `${value[0]}***@${value.split('@')[1]}`;
    else if (field === 'productsOfInterest') out.productsOfInterest = value;
    else out[field] = `[${String(value).length} caracteres]`;
  }
  return out;
}
