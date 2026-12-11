/** Corpo padrão das operações (JSON pequeno): acima disso → 413 sem bufferizar. */
export const DEFAULT_OPERATION_BODY_BYTES = 64 * 1024;

export type BoundedBody =
  { readonly kind: 'OK'; readonly text: string } | { readonly kind: 'TOO_LARGE' };

function declaredTooLarge(req: Request, maxBytes: number): boolean {
  const declared = Number(req.headers.get('content-length') ?? '');
  return Number.isFinite(declared) && declared > maxBytes;
}

/**
 * Lê o corpo com teto de bytes, abortando a leitura assim que o limite é
 * ultrapassado (inclusive em transferências sem `content-length`).
 */
export async function readBoundedBody(req: Request, maxBytes: number): Promise<BoundedBody> {
  if (declaredTooLarge(req, maxBytes)) return { kind: 'TOO_LARGE' };
  if (!req.body) return { kind: 'OK', text: '' };
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return { kind: 'TOO_LARGE' };
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { kind: 'OK', text: new TextDecoder().decode(merged) };
}

/** Profundidade máxima de objetos e listas aceita no JSON do BFF (AGY-08). */
export const MAX_JSON_DEPTH = 32;

export type BoundedJson =
  | { readonly kind: 'OK'; readonly value: unknown }
  | { readonly kind: 'EMPTY' }
  | { readonly kind: 'TOO_LARGE' }
  | { readonly kind: 'INVALID' };

/** Verificação iterativa (sem recursão) da profundidade do JSON já analisado. */
export function exceedsJsonDepth(value: unknown, maxDepth: number = MAX_JSON_DEPTH): boolean {
  const stack: Array<{ node: unknown; depth: number }> = [{ node: value, depth: 0 }];
  while (stack.length > 0) {
    const { node, depth } = stack.pop()!;
    if (node === null || typeof node !== 'object') continue;
    if (depth >= maxDepth) return true;
    for (const child of Object.values(node as Record<string, unknown>)) {
      stack.push({ node: child, depth: depth + 1 });
    }
  }
  return false;
}

/** Corpo JSON lido com teto de bytes e de profundidade; vazio é sinalizado. */
export async function readBoundedJson(req: Request, maxBytes: number): Promise<BoundedJson> {
  const body = await readBoundedBody(req, maxBytes);
  if (body.kind === 'TOO_LARGE') return body;
  if (body.text.trim().length === 0) return { kind: 'EMPTY' };
  try {
    const value: unknown = JSON.parse(body.text);
    return exceedsJsonDepth(value) ? { kind: 'INVALID' } : { kind: 'OK', value };
  } catch {
    return { kind: 'INVALID' };
  }
}
