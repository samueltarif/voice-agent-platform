import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashNativeCredential } from './repositories/native-attempt-credentials.js';
import { deletePendingAgents, sweepOrphanAgents } from './repositories/native-agent-cleanup.js';
import { NativeTelephonyOriginator } from './repositories/native-telephony-originator.js';
import { DrizzleOutboundBudgetRepository } from './repositories/outbound-budget-repository.js';
import { DrizzleOutboundRepository } from './repositories/outbound-repository.js';
import { outboundCampaigns } from './schema/outbound.js';
import { createDisposableTestDatabase } from './test-support/disposable-test-database.js';
import {
  createDurableOutboundFixture,
  type DurableOutboundFixture,
} from './test-support/durable-outbound-fixtures.js';
import {
  createAgentProviderSim,
  createPstnSim,
  NATIVE_TEST_CONFIG,
} from './test-support/native-telephony-harness.js';
import {
  attemptOf,
  reconciliationOfAttempt,
  reservationOf,
  resourceOf,
} from './test-support/native-telephony-queries.js';
import {
  createNativeScenario,
  NATIVE_ESTIMATES,
  NATIVE_TEST_WINDOW,
  type NativeScenario,
} from './test-support/native-telephony-scenario.js';
import {
  createNativeRunner,
  prepareNativeAttempt,
  provisionNativeBudget,
} from './test-support/native-telephony-runner.js';
import { createControlledClock, SCHEDULING_TEST_NOW } from './test-support/scheduling-fixtures.js';

const tdb = await createDisposableTestDatabase('native-origination');

/**
 * B2-3 — originação nativa com fornecedores SIMULADOS e o runner durável da
 * produção: persistência antes de cada efeito externo, desfecho incerto sem
 * rediscagem, limpeza de agentes, barreiras e impedimentos temporários.
 */
describe('B2-3 native origination (Twilio + Millis, simulated)', () => {
  let fx: DurableOutboundFixture;
  const clock = createControlledClock();

  beforeAll(async () => {
    fx = await createDurableOutboundFixture(tdb.db);
    await provisionNativeBudget(tdb.db, [fx.tenantA.organizationId, fx.tenantB.organizationId]);
  });
  afterAll(async () => {
    await tdb.drop();
  });

  function stack() {
    clock.set(SCHEDULING_TEST_NOW);
    const agents = createAgentProviderSim();
    const pstn = createPstnSim();
    const originator = new NativeTelephonyOriginator({
      db: tdb.db,
      agents,
      pstn,
      config: NATIVE_TEST_CONFIG,
      clock: clock.now,
    });
    const runners = createNativeRunner(tdb.db, { originator, clock: clock.now });
    return { agents, pstn, originator, ...runners };
  }

  async function dial(s: ReturnType<typeof stack>, scenario: NativeScenario) {
    const key = await prepareNativeAttempt(tdb.db, scenario, clock.now());
    const result = await s.guarded.originate(key, NATIVE_ESTIMATES);
    return { key, result };
  }

  async function sameDestination(scenario: NativeScenario): Promise<NativeScenario> {
    const job = await new DrizzleOutboundRepository(tdb.db).createJob({
      organizationId: scenario.organizationId,
      campaignId: scenario.campaignId,
      agentId: scenario.agentId,
      agentVersionId: scenario.agentVersionId,
      destinationPhone: scenario.phone,
      idempotencyKey: `native-${randomUUID()}`,
      maxAttempts: 3,
    });
    return { ...scenario, jobId: job.id };
  }

  const org = () => fx.tenantA.organizationId;

  it('persists session, resources and credential hashes before dialing; the call is bound to the durable session', async () => {
    const s = stack();
    const scenario = await createNativeScenario(tdb.db, {
      userId: fx.userId,
      organizationId: org(),
    });
    const { key, result } = await dial(s, scenario);
    expect(result).toMatchObject({ kind: 'COMPLETED', outcome: { kind: 'APPLIED' } });
    const attempt = await attemptOf(tdb.db, key);
    const resource = (await resourceOf(tdb.db, key))!;
    expect(attempt.state).toBe('ORIGINATION_ACCEPTED');
    expect(attempt.callSessionId).toBe(resource.sessionId);
    expect(attempt.providerReference).toBe(resource.callRef);
    const [agentRef] = [...s.agents.alive.keys()];
    expect(resource).toMatchObject({
      status: 'CALL_PLACED',
      agentRef,
      agentName: `VAP-${key.attemptId}`,
    });
    const [spec] = s.agents.created;
    expect(resource.toolCredentialHash).toBe(hashNativeCredential(spec!.toolCredential));
    expect(JSON.stringify(resource)).not.toContain(spec!.toolCredential);
    expect(spec!.tools.map((t) => t.canonicalName)).toContain('scheduling.request_booking');
    const [placed] = s.pstn.placed;
    expect(placed).toMatchObject({
      to: scenario.phone,
      agentRef,
      from: NATIVE_TEST_CONFIG.callerNumber,
    });
    expect(placed!.statusCallbackUrl).toMatch(
      /^https:\/\/vap\.example\.test\/v1\/native\/call-status\?t=/,
    );
    expect(await reconciliationOfAttempt(tdb.db, key)).toMatchObject({
      status: 'AWAITING_REPORT',
      phoneE164: scenario.phone,
    });
  });

  it('holds (never cancels) a second attempt to the same destination while the first is open (AGY-01/02, universal barrier)', async () => {
    const s = stack();
    const scenario = await createNativeScenario(tdb.db, {
      userId: fx.userId,
      organizationId: org(),
    });
    await dial(s, scenario);
    const otherAgent = await createNativeScenario(tdb.db, {
      userId: fx.userId,
      organizationId: org(),
      tools: [],
      phone: { value: scenario.phone, leadId: scenario.leadId },
    });
    for (const next of [await sameDestination(scenario), otherAgent]) {
      const { key, result } = await dial(s, next);
      expect(result).toEqual({ kind: 'NOT_SENT', reason: 'POST_CALL_RECONCILIATION_PENDING' });
      expect((await attemptOf(tdb.db, key)).state).toBe('ORIGINATION_PENDING');
      expect(await reservationOf(tdb.db, key)).toBe('RESERVED');
    }
    expect(s.pstn.placed).toHaveLength(1);
  });

  it('agent refused by the provider: no call, closed reconciliation, destination free', async () => {
    const s = stack();
    const scenario = await createNativeScenario(tdb.db, {
      userId: fx.userId,
      organizationId: org(),
    });
    s.agents.createResults.push({ kind: 'REJECTED', reason: 'HTTP_422' });
    const { key } = await dial(s, scenario);
    expect((await attemptOf(tdb.db, key)).state).toBe('ORIGINATION_REJECTED');
    expect(s.pstn.placed).toHaveLength(0);
    expect(await reconciliationOfAttempt(tdb.db, key)).toMatchObject({
      status: 'RECONCILED',
      reconciledBy: 'system:no-call',
    });
    // Liberação do orçamento é etapa própria, com prova de não envio (estado terminal sem chamada).
    const released = await new DrizzleOutboundBudgetRepository(tdb.db).releaseBudget({
      ...key,
      reason: 'NO_CALL',
    });
    expect(released.kind).toBe('RELEASED');
    const retry = await dial(s, await sameDestination(scenario));
    expect(retry.result).toMatchObject({ kind: 'COMPLETED' });
  });

  it('agent creation without a conclusive answer: no call; the orphan is found by name and deleted', async () => {
    const s = stack();
    const scenario = await createNativeScenario(tdb.db, {
      userId: fx.userId,
      organizationId: org(),
    });
    s.agents.createResults.push({ kind: 'UNKNOWN', reason: 'NO_RESPONSE' });
    const { key } = await dial(s, scenario);
    expect((await attemptOf(tdb.db, key)).state).toBe('ORIGINATION_REJECTED');
    expect((await resourceOf(tdb.db, key))!.status).toBe('AGENT_UNKNOWN');
    const cleanup = {
      db: tdb.db,
      agents: s.agents,
      pstn: s.pstn,
      clock: clock.now,
      orphanAfterMs: 600_000,
      staleCallAfterMs: 600_000,
    };
    s.agents.findUnavailable = true;
    clock.set(new Date(SCHEDULING_TEST_NOW.getTime() + 700_000));
    await sweepOrphanAgents(cleanup);
    expect((await resourceOf(tdb.db, key))!.lastError).toBe('ORPHAN_LOOKUP_UNAVAILABLE');
    s.agents.findUnavailable = false;
    clock.set(new Date(SCHEDULING_TEST_NOW.getTime() + 1_400_000));
    await sweepOrphanAgents(cleanup);
    expect((await resourceOf(tdb.db, key))!.status).toBe('DELETED');
    expect(s.agents.deleted).toHaveLength(1);
  });

  it('call creation without a conclusive answer: OUTCOME_UNKNOWN, no redial, reconciled only with proof', async () => {
    const s = stack();
    const scenario = await createNativeScenario(tdb.db, {
      userId: fx.userId,
      organizationId: org(),
    });
    s.pstn.results.push({ kind: 'UNKNOWN', reason: 'HTTP_500' });
    const { key } = await dial(s, scenario);
    expect((await attemptOf(tdb.db, key)).state).toBe('OUTCOME_UNKNOWN');
    const successor = await s.attempts.prepareAttempt({
      organizationId: key.organizationId,
      jobId: scenario.jobId,
      attemptId: randomUUID(),
      correlationId: randomUUID(),
      intentEventId: randomUUID(),
      now: clock.now(),
    });
    expect(successor.kind).toBe('BLOCKED'); // AGY-04: nenhuma rediscagem com resultado desconhecido
    expect(await reservationOf(tdb.db, key)).toBe('RESERVED');
    await s.runner.reconcile(key);
    expect((await attemptOf(tdb.db, key)).state).not.toBe('NOT_ORIGINATED'); // sem prova: inconclusivo
    s.agents.history.set((await resourceOf(tdb.db, key))!.agentRef!, {
      kind: 'FOUND',
      rawReports: ['{}'],
    });
    await s.runner.reconcile(key);
    const attempt = await attemptOf(tdb.db, key);
    expect(attempt.state).toBe('ORIGINATION_ACCEPTED');
    expect(attempt.callSessionId).toBe((await resourceOf(tdb.db, key))!.sessionId);
  });

  it('failure before the provider is reached is proven not originated by reconciliation', async () => {
    const s = stack();
    const scenario = await createNativeScenario(tdb.db, {
      userId: fx.userId,
      organizationId: org(),
    });
    s.agents.createAgent = async () => {
      throw new Error('process died');
    };
    const { key } = await dial(s, scenario);
    expect((await attemptOf(tdb.db, key)).state).toBe('OUTCOME_UNKNOWN');
    await s.runner.reconcile(key);
    expect((await attemptOf(tdb.db, key)).state).toBe('NOT_ORIGINATED');
    expect(await reconciliationOfAttempt(tdb.db, key)).toMatchObject({ status: 'RECONCILED' });
  });

  it('call refused by the carrier: the agent is released and deleted', async () => {
    const s = stack();
    const scenario = await createNativeScenario(tdb.db, {
      userId: fx.userId,
      organizationId: org(),
    });
    s.pstn.results.push({ kind: 'REJECTED', reason: 'HTTP_400' });
    const { key } = await dial(s, scenario);
    expect((await attemptOf(tdb.db, key)).state).toBe('ORIGINATION_REJECTED');
    expect((await resourceOf(tdb.db, key))!.status).toBe('DELETE_PENDING');
    await deletePendingAgents({
      db: tdb.db,
      agents: s.agents,
      pstn: s.pstn,
      clock: clock.now,
      orphanAfterMs: 1,
      staleCallAfterMs: 1,
    });
    expect((await resourceOf(tdb.db, key))!.status).toBe('DELETED');
    expect(s.agents.deleted).toHaveLength(1);
  });

  it('temporary impediments keep the attempt pending: DRAFT campaign, closed window, missing policy (D-03, AUD-03)', async () => {
    const s = stack();
    const draft = await createNativeScenario(tdb.db, {
      userId: fx.userId,
      organizationId: org(),
      campaignStatus: 'DRAFT',
    });
    const key = await prepareNativeAttempt(tdb.db, draft, clock.now());
    expect(await s.guarded.originate(key, NATIVE_ESTIMATES)).toEqual({
      kind: 'NOT_SENT',
      reason: 'CAMPAIGN_NOT_ACTIVE',
    });
    await tdb.db
      .update(outboundCampaigns)
      .set({ status: 'ACTIVE' })
      .where(eq(outboundCampaigns.id, draft.campaignId));
    clock.set(new Date('2026-12-06T15:00:00Z')); // domingo
    expect(await s.guarded.originate(key, NATIVE_ESTIMATES)).toEqual({
      kind: 'NOT_SENT',
      reason: 'DIALING_WINDOW_CLOSED',
    });
    await tdb.db
      .update(outboundCampaigns)
      .set({ dialingWindow: null })
      .where(eq(outboundCampaigns.id, draft.campaignId));
    clock.set(SCHEDULING_TEST_NOW);
    expect(await s.guarded.originate(key, NATIVE_ESTIMATES)).toEqual({
      kind: 'NOT_SENT',
      reason: 'DIALING_POLICY_INVALID',
    });
    expect((await attemptOf(tdb.db, key)).state).toBe('ORIGINATION_PENDING');
    expect(await reservationOf(tdb.db, key)).toBe('RESERVED');
    expect(s.agents.created).toHaveLength(0);
    const withDefault = createNativeRunner(tdb.db, {
      originator: s.originator,
      clock: clock.now,
      dialing: { required: true, defaultPolicy: NATIVE_TEST_WINDOW },
    });
    expect(await withDefault.guarded.originate(key, NATIVE_ESTIMATES)).toMatchObject({
      kind: 'COMPLETED',
    });
    expect((await attemptOf(tdb.db, key)).state).toBe('ORIGINATION_ACCEPTED');
  });

  it('a published version with a tool that has no native bridge is refused before any external effect', async () => {
    const s = stack();
    const scenario = await createNativeScenario(tdb.db, {
      userId: fx.userId,
      organizationId: org(),
      tools: ['catalog.search'],
    });
    const { key } = await dial(s, scenario);
    expect((await attemptOf(tdb.db, key)).state).toBe('ORIGINATION_REJECTED');
    expect(await resourceOf(tdb.db, key)).toBeNull();
    expect(s.agents.created).toHaveLength(0);
    const sessions = await tdb.db.execute(
      sql`SELECT count(*)::int AS n FROM call_sessions WHERE current_attempt_id = ${key.attemptId}`,
    );
    expect(sessions.rows[0]).toEqual({ n: 0 });
  });

  it('isolates tenants: the same destination in another organization is not blocked', async () => {
    const s = stack();
    const a = await createNativeScenario(tdb.db, { userId: fx.userId, organizationId: org() });
    await dial(s, a);
    const b = await createNativeScenario(tdb.db, {
      userId: fx.userId,
      organizationId: fx.tenantB.organizationId,
    });
    await tdb.db
      .update(outboundCampaigns)
      .set({ dialingWindow: NATIVE_TEST_WINDOW })
      .where(and(eq(outboundCampaigns.id, b.campaignId)));
    const job = await new DrizzleOutboundRepository(tdb.db).createJob({
      organizationId: b.organizationId,
      campaignId: b.campaignId,
      agentId: b.agentId,
      agentVersionId: b.agentVersionId,
      destinationPhone: a.phone,
      idempotencyKey: `native-${randomUUID()}`,
      maxAttempts: 3,
    });
    const { result } = await dial(s, { ...b, jobId: job.id });
    expect(result).toMatchObject({ kind: 'COMPLETED' });
  });
});
