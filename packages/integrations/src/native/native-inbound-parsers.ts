import { validateTwilioSignature } from '../twilio/twilio-signature-validator.js';
import { MILLIS_TOOL_NAMES } from './millis-agent-body.js';
import { isRecord } from './provider-http.js';

/**
 * B2-3 — leitura das entregas da telefonia nativa. A IDENTIDADE da tentativa
 * nunca vem daqui: vem da credencial por tentativa (resolvida no banco). Os
 * campos do corpo só são lidos depois da autenticação.
 */
export interface ParsedToolRequest {
  readonly canonicalName: string;
  readonly arguments: Record<string, unknown>;
}

const MAX_TOOL_BODY = 64 * 1024;

/** Sem `include_metadata` (DEC-084) o corpo da Millis é só o objeto de parâmetros. */
export function parseMillisToolRequest(
  pathToolName: string,
  rawBody: string,
): ParsedToolRequest | null {
  const canonicalName = MILLIS_TOOL_NAMES.get(pathToolName);
  if (!canonicalName || rawBody.length > MAX_TOOL_BODY) return null;
  let value: unknown = {};
  try {
    value = rawBody.trim() ? (JSON.parse(rawBody) as unknown) : {};
  } catch {
    return null;
  }
  return isRecord(value) ? { canonicalName, arguments: value } : null;
}

export interface TwilioStatusCallbackInput {
  /** URL EXATA configurada no `StatusCallback` (base pública + caminho + query na ordem recebida). */
  readonly url: string;
  readonly rawBody: string;
  readonly signature: string | undefined;
  readonly authToken: string;
}

export type TwilioStatusCallback =
  | { readonly kind: 'INVALID_SIGNATURE' }
  | { readonly kind: 'INVALID_PAYLOAD' }
  | {
      readonly kind: 'STATUS';
      readonly callRef: string;
      readonly status: string;
      readonly finished: boolean;
      readonly answered: boolean;
    };

const FINISHED = new Set(['completed', 'busy', 'failed', 'no-answer', 'canceled']);

function formParams(rawBody: string): Record<string, string> | null {
  const params: Record<string, string> = {};
  for (const [key, value] of new URLSearchParams(rawBody)) {
    if (key in params) return null; // chave repetida: assinatura ambígua (fail-closed)
    params[key] = value;
  }
  return params;
}

/**
 * AGY-12 — assinatura sobre a URL exatamente como a Twilio a recebeu (sem
 * reordenar a query) e TODOS os parâmetros do formulário.
 */
export function parseTwilioStatusCallback(input: TwilioStatusCallbackInput): TwilioStatusCallback {
  const params = formParams(input.rawBody);
  if (!params) return { kind: 'INVALID_PAYLOAD' };
  const valid = validateTwilioSignature({
    url: input.url,
    params,
    signature: input.signature,
    authToken: input.authToken,
  });
  if (!valid) return { kind: 'INVALID_SIGNATURE' };
  const callRef = params.CallSid;
  const status = params.CallStatus;
  if (!callRef || !/^CA[0-9a-f]{32}$/.test(callRef) || !status) return { kind: 'INVALID_PAYLOAD' };
  const answered =
    status === 'in-progress' || (status === 'completed' && params.CallDuration !== '0');
  return { kind: 'STATUS', callRef, status, finished: FINISHED.has(status), answered };
}
