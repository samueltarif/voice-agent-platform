import type {
  CallLookupResult,
  PlaceCallRequest,
  PlaceCallResult,
  PstnCallProviderPort,
} from '@voice-agent/contracts';
import {
  isRecord,
  requireHttpsBase,
  sendProviderRequest,
  type FetchLike,
  type HttpOutcome,
} from './provider-http.js';

/**
 * B2-3 — chamada telefônica pela Twilio (REST 2010-04-01) conectada DIRETO
 * ao agente temporário: `<Connect><Stream>` para o `twilio_inbound` da Millis
 * (forma comprovada no Bloco 1). Sem `<Parameter>`: nenhuma correlação pelo
 * conteúdo da mídia (DEC-084). `Record=false` (D-06 D4: sem gravação).
 *
 * Criação: 2xx com `sid` ⇒ ACCEPTED; 4xx ⇒ REJECTED (a Twilio não criou a
 * chamada); 5xx, timeout ou corpo ilegível ⇒ UNKNOWN — nunca "falha".
 */
export interface TwilioPstnProviderOptions {
  readonly accountSid: string;
  readonly authToken: string;
  readonly millisStreamBase: string;
  readonly millisPublicKey: string;
  readonly fetchImpl: FetchLike;
  readonly apiBase?: string;
  readonly timeoutMs?: number;
}

const XML_ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};
const xmlEscape = (value: string) => value.replace(/[&<>"']/g, (ch) => XML_ESCAPES[ch]!);
const SAFE_SEGMENT = /^[A-Za-z0-9_-]{1,128}$/;
const FINISHED = new Set(['completed', 'busy', 'failed', 'no-answer', 'canceled']);

export function buildMillisStreamTwiml(input: {
  readonly streamBase: string;
  readonly publicKey: string;
  readonly agentRef: string;
}): string {
  for (const value of [input.publicKey, input.agentRef]) {
    if (!SAFE_SEGMENT.test(value)) throw new Error('segmento do Stream inválido');
  }
  const url = new URL(`/twilio_inbound/${input.publicKey}/${input.agentRef}`, input.streamBase);
  if (url.protocol !== 'wss:') throw new Error('o Stream da Millis deve usar wss://');
  return `<Response><Connect><Stream url="${xmlEscape(url.toString())}"/></Connect></Response>`;
}

function sidOf(json: unknown): string | null {
  return isRecord(json) && typeof json.sid === 'string' ? json.sid : null;
}

function placedOf(outcome: HttpOutcome): PlaceCallResult {
  if (outcome.kind === 'NO_RESPONSE') return { kind: 'UNKNOWN', reason: 'NO_RESPONSE' };
  const created = outcome.status >= 200 && outcome.status < 300;
  const sid = created ? sidOf(outcome.json) : null;
  if (sid) return { kind: 'ACCEPTED', callRef: sid };
  if (outcome.status >= 400 && outcome.status < 500) {
    return { kind: 'REJECTED', reason: `HTTP_${outcome.status}` };
  }
  return { kind: 'UNKNOWN', reason: created ? 'AMBIGUOUS_RESPONSE' : `HTTP_${outcome.status}` };
}

function callForm(request: PlaceCallRequest, twiml: string): string {
  const form = new URLSearchParams({
    To: request.to,
    From: request.from,
    Twiml: twiml,
    Timeout: String(request.ringTimeoutSeconds),
    TimeLimit: String(request.timeLimitSeconds),
    Record: 'false',
    StatusCallback: request.statusCallbackUrl,
    StatusCallbackMethod: 'POST',
  });
  for (const event of ['initiated', 'ringing', 'answered', 'completed']) {
    form.append('StatusCallbackEvent', event);
  }
  return form.toString();
}

export function createTwilioPstnProvider(options: TwilioPstnProviderOptions): PstnCallProviderPort {
  if (!/^AC[0-9a-f]{32}$/.test(options.accountSid)) throw new Error('Account SID inválido');
  if (options.authToken.length < 16) throw new Error('token da Twilio ausente');
  const api = requireHttpsBase(options.apiBase ?? 'https://api.twilio.com', 'API da Twilio');
  const base = new URL(`/2010-04-01/Accounts/${options.accountSid}/`, api);
  const auth = `Basic ${Buffer.from(`${options.accountSid}:${options.authToken}`).toString('base64')}`;
  const timeoutMs = options.timeoutMs ?? 10_000;
  return {
    providerName: 'twilio',
    async placeCall(request) {
      const twiml = buildMillisStreamTwiml({
        streamBase: options.millisStreamBase,
        publicKey: options.millisPublicKey,
        agentRef: request.agentRef,
      });
      const outcome = await sendProviderRequest(options.fetchImpl, {
        method: 'POST',
        url: new URL('Calls.json', base).toString(),
        headers: { authorization: auth, 'content-type': 'application/x-www-form-urlencoded' },
        body: callForm(request, twiml),
        timeoutMs,
      });
      return placedOf(outcome);
    },
    async lookupCall(callRef): Promise<CallLookupResult> {
      if (!/^CA[0-9a-f]{32}$/.test(callRef)) return { kind: 'NOT_FOUND' };
      const outcome = await sendProviderRequest(options.fetchImpl, {
        method: 'GET',
        url: new URL(`Calls/${callRef}.json`, base).toString(),
        headers: { authorization: auth },
        timeoutMs,
      });
      if (outcome.kind === 'NO_RESPONSE') return { kind: 'UNAVAILABLE' };
      if (outcome.status === 404) return { kind: 'NOT_FOUND' };
      const status = isRecord(outcome.json) ? outcome.json.status : undefined;
      if (outcome.status !== 200 || typeof status !== 'string') return { kind: 'UNAVAILABLE' };
      return { kind: 'EXISTS', finished: FINISHED.has(status) };
    },
  };
}
