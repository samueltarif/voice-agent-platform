import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMillisClient, summarizeValidation } from '../src/millis-client.mjs';
import {
  createTwilioClient,
  twilioSignature,
  validTwilioSignature,
} from '../src/twilio-client.mjs';

const SID = `AC${'0'.repeat(32)}`;
const ARMED = { kind: 'ARMED' };

function fakeFetch(responses) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url: String(url), ...init });
    const [status, body] = responses.shift() ?? [200, {}];
    return {
      ok: status < 400,
      status,
      text: async () => JSON.stringify(body),
      json: async () => body,
    };
  };
  return { impl, calls };
}

test('Twilio: createCall exige portão e envia Record=false, TimeLimit e eventos de status', async () => {
  const { impl, calls } = fakeFetch([[201, { sid: `CA${'1'.repeat(32)}`, status: 'queued' }]]);
  const twilio = createTwilioClient({
    accountSid: SID,
    authToken: 'x'.repeat(32),
    fetchImpl: impl,
  });
  const input = {
    to: '+5511999990000',
    from: '+15550000000',
    twiml: '<Response/>',
    statusCallback: 'https://t/s',
    ringTimeout: 25,
    timeLimit: 240,
  };
  await assert.rejects(twilio.createCall({ kind: 'REFUSED' }, input), /portão/);
  assert.equal(calls.length, 0);
  const created = await twilio.createCall(ARMED, input);
  assert.equal(created.callSid, `CA${'1'.repeat(32)}`);
  const form = new URLSearchParams(calls[0].body);
  assert.equal(calls[0].url, `https://api.twilio.com/2010-04-01/Accounts/${SID}/Calls.json`);
  assert.equal(form.get('Record'), 'false');
  assert.equal(form.get('TimeLimit'), '240');
  assert.equal(form.get('Timeout'), '25');
  assert.deepEqual(form.getAll('StatusCallbackEvent'), [
    'initiated',
    'ringing',
    'answered',
    'completed',
  ]);
  assert.ok(calls[0].headers.authorization.startsWith('Basic '));
});

test('Twilio: validação de configuração e assinatura', () => {
  assert.throws(() => createTwilioClient({ accountSid: 'x', authToken: 'y'.repeat(32) }), /SID/);
  const params = { CallSid: 'CA1', CallStatus: 'completed' };
  const sig = twilioSignature('segredo', 'https://h/p?t=1', params);
  assert.equal(validTwilioSignature('segredo', 'https://h/p?t=1', params, sig), true);
  assert.equal(validTwilioSignature('segredo', 'https://h/p?t=2', params, sig), false);
  assert.equal(
    validTwilioSignature('segredo', 'https://h/p?t=1', { ...params, CallStatus: 'busy' }, sig),
    false,
  );
  assert.equal(validTwilioSignature('segredo', 'https://h/p?t=1', params, undefined), false);
});

test('Millis: criar/excluir exigem portão; cabeçalho authorization; 422 sem ecoar valores', async () => {
  const { impl, calls } = fakeFetch([
    [
      422,
      {
        detail: [
          { loc: ['body', 'config', 'flow', 'response_delay'], msg: 'x', input: 'SEGREDO-ECOADO' },
        ],
      },
    ],
    [200, { id: 'agente-1', name: 'n' }],
    [200, { success: true }],
  ]);
  const millis = createMillisClient({
    privateKey: 'k'.repeat(32),
    apiBase: 'https://api-west.millis.ai',
    fetchImpl: impl,
  });
  await assert.rejects(millis.createAgent(null, {}), /portão/);
  const refused = await millis.createAgent(ARMED, { name: 'n', config: {} });
  assert.deepEqual(refused, {
    status: 422,
    agentId: null,
    validationError: ['body.config.flow.response_delay'],
  });
  assert.equal(JSON.stringify(refused).includes('SEGREDO'), false);
  assert.equal((await millis.createAgent(ARMED, { name: 'n', config: {} })).agentId, 'agente-1');
  assert.deepEqual(await millis.deleteAgent(ARMED, 'agente-1'), { status: 200, success: true });
  assert.equal(calls[1].headers.authorization, 'k'.repeat(32));
  assert.equal(calls[2].method, 'DELETE');
  assert.equal(calls[2].url, 'https://api-west.millis.ai/agents/agente-1');
  assert.deepEqual(summarizeValidation(null), []);
  assert.throws(
    () => createMillisClient({ privateKey: 'k'.repeat(32), apiBase: 'http://x' }),
    /https/,
  );
});
