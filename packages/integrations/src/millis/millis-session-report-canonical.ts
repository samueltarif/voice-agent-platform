import { MAX_ARGUMENT_DEPTH } from './millis-session-report-scan.js';

/**
 * B2-1 (AGY-17) — forma canônica dos argumentos para a conferência
 * `chat` × `function_calls`: chaves ordenadas, sem recursão e com tetos de
 * profundidade e tamanho. Substitui o `stableJson` recursivo e sem limite.
 */

/** Teto da forma canônica (os argumentos já têm teto de tamanho e profundidade). */
const MAX_CANONICAL_LENGTH = 256 * 1024;

/**
 * Forma canônica ITERATIVA (sem recursão) e limitada: chaves ordenadas,
 * profundidade ≤ `MAX_ARGUMENT_DEPTH` e tamanho ≤ `MAX_CANONICAL_LENGTH`.
 * `null` = não comparável (nunca tratado como igual).
 */
export function canonicalJson(value: unknown): string | null {
  const out: string[] = [];
  let length = 0;
  const stack: Array<{ node: unknown; depth: number } | { text: string }> = [
    { node: value, depth: 0 },
  ];
  while (stack.length > 0) {
    const item = stack.pop()!;
    if ('text' in item) {
      out.push(item.text);
      length += item.text.length;
    } else {
      const pushed = pushCanonical(stack, item.node, item.depth);
      if (pushed === null) return null;
    }
    if (length > MAX_CANONICAL_LENGTH) return null;
  }
  return out.join('');
}

type CanonicalStack = Array<{ node: unknown; depth: number } | { text: string }>;

function pushContainer(stack: CanonicalStack, node: object, depth: number): void {
  const isArray = Array.isArray(node);
  const record = node as Record<string, unknown>;
  const entries: Array<readonly [string | null, unknown]> = isArray
    ? (node as unknown[]).map((value) => [null, value] as const)
    : Object.keys(node)
        .sort()
        .map((key) => [key, record[key]] as const);
  // Empilha em ordem inversa: fechamento, depois os itens do último ao primeiro.
  stack.push({ text: isArray ? ']' : '}' });
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const [key, value] = entries[i]!;
    stack.push({ node: value, depth: depth + 1 });
    stack.push({ text: (i > 0 ? ',' : '') + (key === null ? '' : `${JSON.stringify(key)}:`) });
  }
  stack.push({ text: isArray ? '[' : '{' });
}

function pushCanonical(stack: CanonicalStack, node: unknown, depth: number): true | null {
  if (typeof node !== 'object' || node === null) {
    stack.push({ text: JSON.stringify(node ?? null) ?? 'null' });
    return true;
  }
  if (depth >= MAX_ARGUMENT_DEPTH) return null;
  pushContainer(stack, node, depth);
  return true;
}

// Assinaturas (nome + forma canônica) para comparar as duas listas sem expor valores.
export const signature = (name: string, args: unknown): string | null => {
  const canonical = canonicalJson(args);
  return canonical === null ? null : `${name}\u0000${canonical}`;
};

export function sameMultiset(
  a: readonly (string | null)[],
  b: readonly (string | null)[],
): boolean {
  if (a.length !== b.length || a.includes(null) || b.includes(null)) return false;
  return [...a].sort().join('\u0001') === [...b].sort().join('\u0001');
}

const nameOf = (sig: string) => sig.slice(0, sig.indexOf('\u0000'));

function countOf(items: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  return counts;
}

/**
 * Duplicidade EFETIVA (B2-0, caso L3): só quando as listas têm tamanhos
 * diferentes e a maior repete uma chamada IDÊNTICA (nome e argumentos) mais
 * vezes do que a outra tem chamadas desse nome — excedente compatível com
 * execução ou registro em dobro. Repetição legítima (ex.: nova consulta após
 * falha técnica, com ids e resultados próprios) aparece nas duas listas e
 * não é duplicidade; nunca se deduplica só por nome e argumentos.
 */
export function hasSurplusDuplicate(
  executed: readonly (string | null)[],
  observed: readonly (string | null)[],
) {
  if (executed.length === observed.length) return false;
  const [longer, shorter] =
    executed.length > observed.length ? [executed, observed] : [observed, executed];
  const known = (items: readonly (string | null)[]) => items.filter((i): i is string => i !== null);
  const names = countOf(known(shorter).map(nameOf));
  return [...countOf(known(longer))].some(([sig, n]) => n > 1 && n > (names.get(nameOf(sig)) ?? 0));
}
