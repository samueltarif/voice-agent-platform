/**
 * B2-3 — transporte HTTP mínimo dos fornecedores da telefonia nativa, com
 * `fetch` injetável (simuladores nos testes; nenhuma rede no CI). Nenhum
 * corpo de resposta ou de erro é registrado: podem ecoar segredos e dados.
 */
export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export type HttpOutcome =
  | { readonly kind: 'RESPONSE'; readonly status: number; readonly json: unknown }
  | { readonly kind: 'NO_RESPONSE' };

export interface HttpRequest {
  readonly method: 'GET' | 'POST' | 'DELETE';
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string | undefined;
  readonly timeoutMs: number;
}

function parseJson(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** Timeout, rede ou corpo ilegível ⇒ `NO_RESPONSE` (o chamador decide se é desconhecido). */
export async function sendProviderRequest(
  fetchImpl: FetchLike,
  request: HttpRequest,
): Promise<HttpOutcome> {
  try {
    const response = await fetchImpl(request.url, {
      method: request.method,
      headers: request.headers,
      ...(request.body !== undefined ? { body: request.body } : {}),
      signal: AbortSignal.timeout(request.timeoutMs),
    });
    return { kind: 'RESPONSE', status: response.status, json: parseJson(await response.text()) };
  } catch {
    return { kind: 'NO_RESPONSE' };
  }
}

export function requireHttpsBase(value: string, label: string): URL {
  const url = new URL(value);
  if (url.protocol !== 'https:') throw new Error(`${label} deve usar https://`);
  return url;
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
