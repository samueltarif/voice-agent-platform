/**
 * E2-V2 — cliente mínimo da Twilio (REST 2010-04-01), com `fetch`
 * injetável. Operações que GERAM CUSTO (`createCall`) exigem o portão de
 * armamento (`guard.mjs`); leitura de saldo e de chamada não geram custo.
 * Credenciais só em memória; nunca entram em registro (redação por valor).
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const API = 'https://api.twilio.com/2010-04-01';

export function createTwilioClient({ accountSid, authToken, fetchImpl = fetch }) {
  if (!/^AC[0-9a-f]{32}$/.test(accountSid ?? '')) throw new Error('TWILIO_ACCOUNT_SID inválido');
  if (typeof authToken !== 'string' || authToken.length < 16) {
    throw new Error('TWILIO_AUTH_TOKEN ausente');
  }
  const auth = `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`;
  const base = `${API}/Accounts/${accountSid}`;

  async function call(method, path, form) {
    const response = await fetchImpl(`${base}${path}`, {
      method,
      headers: {
        authorization: auth,
        ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
      },
      body: form ? new URLSearchParams(form).toString() : undefined,
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`Twilio ${method} ${path}: HTTP ${response.status}`);
    return JSON.parse(text);
  }

  return {
    /** GERA CUSTO. `armed` = recibo do portão (`guard.assertArmed`). */
    async createCall(armed, { to, from, twiml, statusCallback, ringTimeout, timeLimit }) {
      if (armed?.kind !== 'ARMED') throw new Error('createCall exige portão armado');
      const form = {
        To: to,
        From: from,
        Twiml: twiml,
        Timeout: String(ringTimeout),
        TimeLimit: String(timeLimit),
        Record: 'false',
        StatusCallback: statusCallback,
        StatusCallbackMethod: 'POST',
      };
      const body = new URLSearchParams(form);
      for (const event of ['initiated', 'ringing', 'answered', 'completed']) {
        body.append('StatusCallbackEvent', event);
      }
      const response = await fetchImpl(`${base}/Calls.json`, {
        method: 'POST',
        headers: { authorization: auth, 'content-type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });
      if (!response.ok) throw new Error(`Twilio createCall: HTTP ${response.status}`);
      const created = JSON.parse(await response.text());
      return { callSid: created.sid, status: created.status };
    },
    fetchCall: (callSid) => call('GET', `/Calls/${callSid}.json`),
    fetchBalance: () => call('GET', '/Balance.json'),
  };
}

/** `X-Twilio-Signature`: HMAC-SHA1 (base64) de URL + pares chave/valor ordenados. */
export function twilioSignature(authToken, url, params) {
  const data = Object.keys(params)
    .sort()
    .reduce((acc, key) => acc + key + params[key], url);
  return createHmac('sha1', authToken).update(data, 'utf8').digest('base64');
}

export function validTwilioSignature(authToken, url, params, given) {
  if (typeof given !== 'string' || !given) return false;
  const expected = Buffer.from(twilioSignature(authToken, url, params));
  const actual = Buffer.from(given);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
