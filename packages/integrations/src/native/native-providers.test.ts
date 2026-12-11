import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { TemporaryAgentSpec } from '@voice-agent/contracts';
import { agent, lead, report } from '../millis/millis-session-report-test-kit.js';
import { MILLIS_TOOL_CREDENTIAL_HEADER } from './millis-agent-body.js';
import { createMillisAgentProvider } from './millis-agent-provider.js';
import { millisSessionReportCodec } from './millis-session-report-codec.js';
import { parseMillisToolRequest, parseTwilioStatusCallback } from './native-inbound-parsers.js';
import { createNativeProviderSimulator } from './native-provider-simulator.js';
import { createTwilioPstnProvider } from './twilio-pstn-provider.js';

/** B2-3 — clientes dos fornecedores contra o simulador HTTP (nenhuma rede, nenhum custo). */
const SID = `AC${'0'.repeat(32)}`;
const TOKEN = 'twilio-auth-token-synthetic';
const SPEC: TemporaryAgentSpec = {
  name: 'VAP-attempt-1',
  prompt: 'prompt sintético',
  firstMessage: 'Olá!',
  languageCode: 'pt-BR',
  voice: { provider: 'synthetic', voiceId: 'v1' },
  maxDurationSeconds: 300,
  maxIdleSeconds: 20,
  tools: [
    {
      canonicalName: 'scheduling.find_slots',
      description: 'consulta',
      params: [{ name: 'day', type: 'string', description: 'dia', required: false }],
    },
  ],
  toolEndpointBase: 'https://vap.example.test/v1/native/agent-tools',
  toolCredential: 'C'.repeat(43),
  reportEndpointUrl: `https://vap.example.test/v1/native/session-reports?t=${'R'.repeat(43)}`,
};

function providers() {
  const sim = createNativeProviderSimulator();
  const agents = createMillisAgentProvider({
    apiBase: 'https://millis.example.test',
    privateKey: 'private-key-synthetic',
    fetchImpl: sim.fetch,
  });
  const pstn = createTwilioPstnProvider({
    accountSid: SID,
    authToken: TOKEN,
    millisStreamBase: 'wss://millis-stream.example.test',
    millisPublicKey: 'pubkey',
    fetchImpl: sim.fetch,
    apiBase: 'https://twilio.example.test',
  });
  return { sim, agents, pstn };
}

const call = {
  to: '+5511999990000',
  from: '+5511333330000',
  agentRef: 'agt_1',
  statusCallbackUrl: `https://vap.example.test/v1/native/call-status?t=${'S'.repeat(43)}`,
  ringTimeoutSeconds: 25,
  timeLimitSeconds: 300,
};

describe('temporary agent at the provider (DEC-084)', () => {
  it('creates the agent WITHOUT include_metadata, with the per-attempt credential and report URL', async () => {
    const { sim, agents } = providers();
    expect(await agents.createAgent(SPEC)).toEqual({ kind: 'CREATED', agentRef: 'agt_1' });
    const body = sim.agents.get('agt_1')!.body as {
      name: string;
      config: { tools: Array<Record<string, unknown>>; session_data_webhook: string };
    };
    expect(body.name).toBe('VAP-attempt-1');
    const tool = body.config.tools[0]!;
    expect(tool).not.toHaveProperty('include_metadata');
    expect(JSON.stringify(body)).not.toContain('include_metadata');
    expect(tool.name).toBe('vap_find_slots');
    expect(tool.webhook).toBe('https://vap.example.test/v1/native/agent-tools/vap_find_slots');
    expect(tool.header).toEqual({ [MILLIS_TOOL_CREDENTIAL_HEADER]: SPEC.toolCredential });
    expect(body.config.session_data_webhook).toBe(SPEC.reportEndpointUrl);
  });

  it('maps 4xx to REJECTED and 5xx, timeouts or bodies without id to UNKNOWN (never assumed)', async () => {
    const { sim, agents } = providers();
    sim.failNext('createAgent', { status: 422 });
    sim.failNext('createAgent', { status: 503 });
    sim.failNext('createAgent', 'NO_RESPONSE');
    sim.failNext('createAgent', { status: 200, body: { ok: true } });
    expect((await agents.createAgent(SPEC)).kind).toBe('REJECTED');
    expect((await agents.createAgent(SPEC)).kind).toBe('UNKNOWN');
    expect((await agents.createAgent(SPEC)).kind).toBe('UNKNOWN');
    expect((await agents.createAgent(SPEC)).kind).toBe('UNKNOWN');
  });

  it('deletes idempotently, finds orphans by exact name and reads the session history', async () => {
    const { sim, agents } = providers();
    await agents.createAgent(SPEC);
    expect(await agents.findAgentsByName('VAP-attempt-1')).toEqual({
      kind: 'FOUND',
      agentRefs: ['agt_1'],
    });
    expect(await agents.fetchSessionHistory('agt_1')).toEqual({ kind: 'NONE' });
    sim.history.set('agt_1', [{ session_id: 's1', chat: [] }]);
    expect(await agents.fetchSessionHistory('agt_1')).toMatchObject({ kind: 'FOUND' });
    expect(await agents.deleteAgent('agt_1')).toBe('DELETED');
    expect(await agents.deleteAgent('agt_1')).toBe('NOT_FOUND');
    sim.failNext('listAgents', { status: 200, body: { unexpected: true } });
    expect(await agents.findAgentsByName('x')).toEqual({ kind: 'UNAVAILABLE' });
  });
});

describe('phone call connected straight to the agent', () => {
  it('places the call with the Stream TwiML, no recording and the per-attempt status callback', async () => {
    const { sim, pstn } = providers();
    const placed = await pstn.placeCall(call);
    expect(placed.kind).toBe('ACCEPTED');
    const form = [...sim.calls.values()][0]!.form;
    expect(form.get('Record')).toBe('false');
    expect(form.get('Twiml')).toBe(
      '<Response><Connect><Stream url="wss://millis-stream.example.test/twilio_inbound/pubkey/agt_1"/></Connect></Response>',
    );
    expect(form.get('Twiml')).not.toContain('<Parameter');
    expect(form.get('StatusCallback')).toBe(call.statusCallbackUrl);
    expect(form.getAll('StatusCallbackEvent')).toEqual([
      'initiated',
      'ringing',
      'answered',
      'completed',
    ]);
  });

  it('never turns an ambiguous creation into a failure; looks calls up for reconciliation', async () => {
    const { sim, pstn } = providers();
    sim.failNext('createCall', { status: 400 });
    sim.failNext('createCall', { status: 500 });
    sim.failNext('createCall', 'NO_RESPONSE');
    expect((await pstn.placeCall(call)).kind).toBe('REJECTED');
    expect((await pstn.placeCall(call)).kind).toBe('UNKNOWN');
    expect((await pstn.placeCall(call)).kind).toBe('UNKNOWN');
    const placed = await pstn.placeCall(call);
    if (placed.kind !== 'ACCEPTED') throw new Error(placed.kind);
    expect(await pstn.lookupCall(placed.callRef)).toEqual({ kind: 'EXISTS', finished: false });
    sim.calls.get(placed.callRef)!.status = 'completed';
    expect(await pstn.lookupCall(placed.callRef)).toEqual({ kind: 'EXISTS', finished: true });
    expect(await pstn.lookupCall(`CA${'f'.repeat(32)}`)).toEqual({ kind: 'NOT_FOUND' });
  });
});

const sign = (url: string, params: Record<string, string>) =>
  createHmac('sha1', TOKEN)
    .update(
      Object.keys(params)
        .sort()
        .reduce((acc, k) => acc + k + params[k], url),
    )
    .digest('base64');

describe('inbound deliveries', () => {
  const url = `https://vap.example.test/v1/native/call-status?t=${'S'.repeat(43)}`;
  const params = { CallSid: `CA${'a'.repeat(32)}`, CallStatus: 'completed', CallDuration: '42' };
  const raw = new URLSearchParams(params).toString();

  it('accepts a status callback only with the signature over the exact URL and every parameter (AGY-12)', () => {
    const ok = parseTwilioStatusCallback({
      url,
      rawBody: raw,
      signature: sign(url, params),
      authToken: TOKEN,
    });
    expect(ok).toEqual({
      kind: 'STATUS',
      callRef: params.CallSid,
      status: 'completed',
      finished: true,
      answered: true,
    });
    const tampered = new URLSearchParams({ ...params, CallStatus: 'busy' }).toString();
    expect(
      parseTwilioStatusCallback({
        url,
        rawBody: tampered,
        signature: sign(url, params),
        authToken: TOKEN,
      }).kind,
    ).toBe('INVALID_SIGNATURE');
    expect(
      parseTwilioStatusCallback({
        url: `${url}&x=1`,
        rawBody: raw,
        signature: sign(url, params),
        authToken: TOKEN,
      }).kind,
    ).toBe('INVALID_SIGNATURE');
    expect(
      parseTwilioStatusCallback({
        url,
        rawBody: `${raw}&CallStatus=busy`,
        signature: 'x',
        authToken: TOKEN,
      }).kind,
    ).toBe('INVALID_PAYLOAD');
  });

  it('reads tool calls without metadata and refuses unknown tools', () => {
    expect(
      parseMillisToolRequest(
        'vap_request_booking',
        '{"listRevision":1,"option":2,"leadConfirmation":"sim"}',
      ),
    ).toEqual({
      canonicalName: 'scheduling.request_booking',
      arguments: { listRevision: 1, option: 2, leadConfirmation: 'sim' },
    });
    expect(parseMillisToolRequest('vap_find_slots', '')).toEqual({
      canonicalName: 'scheduling.find_slots',
      arguments: {},
    });
    expect(parseMillisToolRequest('vap_delete_everything', '{}')).toBeNull();
    expect(parseMillisToolRequest('vap_find_slots', '[1]')).toBeNull();
  });
});

describe('report codec (D-06 minimisation)', () => {
  const full = report([agent('Olá, tudo bem?'), lead('Tudo.')], [], {
    agent_id: 'agt_1',
    agent_config: { prompt: 'segredo', session_data_webhook: 'https://x?t=token' },
    voip: { from: '+551100000000', to: '+551199999999' },
    recording: { url: 'https://rec' },
    metadata: { a: 1 },
    brand_new_field: 1,
  });

  it('drops prompts, tokens, numbers and recordings but keeps what reconciliation needs', () => {
    const minimized = millisSessionReportCodec.minimize(JSON.stringify(full))!;
    const text = JSON.stringify(minimized);
    for (const forbidden of ['segredo', 'token', '+5511', 'https://rec', 'agent_config', 'voip']) {
      expect(text).not.toContain(forbidden);
    }
    expect(minimized).toMatchObject({
      session_id: full.session_id,
      agent_id: 'agt_1',
      call_status: 'user-ended',
    });
    expect(minimized._vap_unknown_top_level_keys).toBe(1);
    expect(millisSessionReportCodec.identity(minimized)).toEqual({
      sessionRef: full.session_id,
      agentRef: 'agt_1',
    });
    const normalized = millisSessionReportCodec.normalize(
      minimized,
      new Date('2026-12-11T12:00:00Z'),
    );
    expect(normalized).toMatchObject({ integrity: 'COMPLETE', endReason: 'LEAD_HANGUP' });
    expect(
      millisSessionReportCodec.normalize({ session_id: 's', chat: 'texto' }, new Date()),
    ).toBeNull();
    expect(millisSessionReportCodec.minimize('{"chat":[]}')).toBeNull();
  });
});
