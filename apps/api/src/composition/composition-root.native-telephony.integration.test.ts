import { createHmac } from 'node:crypto';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createNativeProviderSimulator } from '@voice-agent/integrations';
import {
  attemptOf,
  createControlledClock,
  createDisposableTestDatabase,
  createDurableOutboundFixture,
  createNativeRunner,
  createNativeScenario,
  inboxOf,
  meetingsOfLead,
  NATIVE_ESTIMATES,
  NATIVE_TEST_WINDOW,
  prepareNativeAttempt,
  provisionNativeBudget,
  reconciliationOfAttempt,
  resourceOf,
  SCHEDULING_TEST_NOW,
  type DurableOutboundFixture,
} from '@voice-agent/database/test-support';
import { createNullLogger } from '@voice-agent/logger';
import { composeNativeTelephony } from './composition-root.native-telephony.js';

const tdb = await createDisposableTestDatabase('native-e2e');
const AUTH = 'twilio-auth-token-synthetic';
const BASE = 'https://vap.example.test';

/**
 * Grupo 2 — PONTA A PONTA pela raiz de composição real: clientes Millis e
 * Twilio reais contra o SIMULADOR HTTP, codec real, borda HTTP real (Hono),
 * assinatura real e banco descartável. Nenhuma rede, ligação ou crédito.
 */
describe('native telephony end to end (composition root, simulated providers)', () => {
  let fx: DurableOutboundFixture;
  const clock = createControlledClock(new Date(SCHEDULING_TEST_NOW.getTime() - 30 * 60_000));
  const sim = createNativeProviderSimulator();
  const composition = composeNativeTelephony({
    db: tdb.db,
    fetchImpl: sim.fetch,
    logger: createNullLogger(),
    clock: clock.now,
    millis: {
      apiBase: 'https://millis.example.test',
      privateKey: 'millis-private-key-synthetic',
      publicKey: 'pubkey',
      streamBase: 'wss://millis-stream.example.test',
    },
    twilio: {
      accountSid: `AC${'1'.repeat(32)}`,
      authToken: AUTH,
      apiBase: 'https://twilio.example.test',
    },
    telephony: {
      publicBaseUrl: BASE,
      callerNumber: '+5511333330000',
      deployment: {
        voice: { provider: 'synthetic', voiceId: 'v1' },
        maxDurationSeconds: 300,
        maxIdleSeconds: 20,
      },
      ringTimeoutSeconds: 25,
      toolCredentialTtlMs: 600_000,
      reportWindowMs: 86_400_000,
    },
    maintenance: {
      owner: 'e2e',
      historyCheckIntervalMs: 60_000,
      orphanAfterMs: 600_000,
      staleCallAfterMs: 900_000,
      reportOverdueMinutes: 120,
    },
    defaultDialingWindow: NATIVE_TEST_WINDOW,
    reportGraceMs: 300_000,
    toolTimeoutMs: 5_000,
  });
  const app = new Hono();
  composition.registerRoutes(app);

  beforeAll(async () => {
    fx = await createDurableOutboundFixture(tdb.db);
    await provisionNativeBudget(tdb.db, [fx.tenantA.organizationId]);
  });
  afterAll(async () => {
    await tdb.drop();
  });

  const pathOf = (url: string) => {
    const u = new URL(url);
    return `${u.pathname}${u.search}`;
  };
  const sign = (url: string, params: Record<string, string>) =>
    createHmac('sha1', AUTH)
      .update(
        Object.keys(params)
          .sort()
          .reduce((acc, k) => acc + k + params[k], url),
      )
      .digest('base64');

  async function twilioStatus(
    url: string,
    params: Record<string, string>,
    signature = sign(url, params),
  ) {
    return app.request(pathOf(url), {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'x-twilio-signature': signature,
      },
      body: new URLSearchParams(params).toString(),
    });
  }

  it('dials, runs the tools, ends the call, receives the report and books the meeting', async () => {
    const scenario = await createNativeScenario(tdb.db, {
      userId: fx.userId,
      organizationId: fx.tenantA.organizationId,
    });
    const runner = createNativeRunner(tdb.db, {
      originator: composition.originator,
      clock: clock.now,
      dialing: composition.dialing,
    });
    const key = await prepareNativeAttempt(tdb.db, scenario, clock.now());
    expect(await runner.guarded.originate(key, NATIVE_ESTIMATES)).toMatchObject({
      kind: 'COMPLETED',
    });

    // Agente temporário (DEC-084) e chamada sem gravação, conectada direto ao agente.
    const [agentRef, agent] = [...sim.agents][0]!;
    type ToolDef = { name: string; webhook: string; header: Record<string, string> };
    const config = agent!.body.config as { tools: ToolDef[]; session_data_webhook: string };
    expect(JSON.stringify(agent!.body)).not.toContain('include_metadata');
    const [callSid, call] = [...sim.calls][0]!;
    expect(call!.form.get('Record')).toBe('false');
    expect(call!.form.get('Twiml')).toContain(`/twilio_inbound/pubkey/${agentRef}`);
    expect((await attemptOf(tdb.db, key)).providerReference).toBe(callSid);

    // Status assinado: atendida.
    const statusUrl = call!.form.get('StatusCallback')!;
    expect(
      (await twilioStatus(statusUrl, { CallSid: callSid!, CallStatus: 'in-progress' })).status,
    ).toBe(204);
    expect(
      (await twilioStatus(statusUrl, { CallSid: callSid!, CallStatus: 'in-progress' }, 'forged'))
        .status,
    ).toBe(401);

    // Ferramentas com a credencial por tentativa no cabeçalho.
    const tool = (name: string, args: unknown, credential?: string) => {
      const def = config.tools.find((t) => t.name === name)!;
      return app.request(pathOf(def.webhook), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(credential === undefined ? def.header : { 'x-vap-attempt-credential': credential }),
        },
        body: JSON.stringify(args),
      });
    };
    expect(await (await tool('vap_find_slots', {}, 'x'.repeat(43))).json()).toEqual({
      status: 'REJECTED',
      reason: 'TOOL_UNAVAILABLE',
    });
    type Offered = {
      status: string;
      result: { listRevision: number; options: Array<{ confirmationQuestion: string }> };
    };
    const found = (await (await tool('vap_find_slots', {})).json()) as Offered;
    expect(found).toMatchObject({ status: 'OK', result: { status: 'OFFERED' } });
    const option = found.result.options[0]!;
    const args = {
      listRevision: found.result.listRevision,
      option: 1,
      leadConfirmation: 'Sim, pode marcar.',
    };
    expect(await (await tool('vap_request_booking', args)).json()).toMatchObject({
      status: 'OK',
      result: { status: 'PENDING_CONFIRMATION' },
    });

    // Fim da chamada (assinado) ⇒ ferramentas revogadas; relatório continua aceito.
    const done = { CallSid: callSid!, CallStatus: 'completed', CallDuration: '95' };
    expect((await twilioStatus(statusUrl, done)).status).toBe(204);
    expect(await (await tool('vap_find_slots', {})).json()).toEqual({
      status: 'REJECTED',
      reason: 'TOOL_UNAVAILABLE',
    });
    const session = 'sess-e2e-1';
    const call1 = {
      id: 'c1',
      type: 'function',
      function: { name: 'vap_find_slots', arguments: '{}' },
    };
    const call2 = {
      id: 'c2',
      type: 'function',
      function: { name: 'vap_request_booking', arguments: JSON.stringify(args) },
    };
    const millisReport = {
      session_id: session,
      agent_id: agentRef,
      call_status: 'user-ended',
      duration: 95,
      chat: [
        { role: 'assistant', content: 'Olá! Aqui é a assistente virtual de teste.' },
        { role: 'user', content: 'Oi, pode falar.' },
        { role: 'assistant', content: null, tool_calls: [call1] },
        {
          role: 'tool',
          name: 'vap_find_slots',
          tool_call_id: 'c1',
          content: '{"status":"OFFERED"}',
        },
        { role: 'assistant', content: option.confirmationQuestion },
        { role: 'user', content: 'Sim, pode marcar.' },
        { role: 'assistant', content: null, tool_calls: [call2] },
        {
          role: 'tool',
          name: 'vap_request_booking',
          tool_call_id: 'c2',
          content: '{"status":"PENDING_CONFIRMATION"}',
        },
        { role: 'assistant', content: 'Anotei o seu pedido. Obrigada!' },
      ],
      function_calls: [
        { name: 'vap_find_slots', params: { session_id: session }, result: '{}' },
        { name: 'vap_request_booking', params: { ...args, session_id: session }, result: '{}' },
      ],
      agent_config: {
        prompt: 'segredo do prompt',
        session_data_webhook: config.session_data_webhook,
      },
      voip: { from: '+5511333330000', to: scenario.phone },
    };
    const post = (url: string) =>
      app.request(pathOf(url), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(millisReport),
      });
    expect((await post(`${BASE}/v1/native/session-reports?t=${'z'.repeat(43)}`)).status).toBe(401);
    expect((await post(config.session_data_webhook)).status).toBe(200);
    expect((await post(config.session_data_webhook)).status).toBe(200); // reentrega
    const [stored] = await inboxOf(tdb.db, key);
    expect(JSON.stringify(stored!.body)).not.toContain('segredo do prompt');
    expect(JSON.stringify(stored!.body)).not.toContain(scenario.phone);

    // Manutenção: processa, reconcilia, agenda e só então exclui o agente.
    expect(await composition.maintenance.runOnce()).toMatchObject({
      reportsProcessed: 1,
      agentsDeleted: 1,
    });
    expect(await reconciliationOfAttempt(tdb.db, key)).toMatchObject({ status: 'RECONCILED' });
    expect(await meetingsOfLead(tdb.db, key.organizationId, scenario.leadId)).toHaveLength(1);
    expect(await resourceOf(tdb.db, key)).toMatchObject({
      status: 'DELETED',
      providerSessionRef: session,
    });
    expect(sim.deletedAgents).toEqual([agentRef]);
    expect((await inboxOf(tdb.db, key)).length).toBe(1);
  });
});
