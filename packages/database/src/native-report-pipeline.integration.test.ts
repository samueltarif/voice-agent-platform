import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { claimDueReports } from './repositories/report-inbox-claims.js';
import { NativeReportProcessor } from './repositories/report-inbox-processor.js';
import { DrizzlePostCallReconciliationService } from './repositories/post-call-reconciliation-service.js';
import { createDisposableTestDatabase } from './test-support/disposable-test-database.js';
import {
  createDurableOutboundFixture,
  type DurableOutboundFixture,
} from './test-support/durable-outbound-fixtures.js';
import { rawTestReport, TEST_REPORT_CODEC } from './test-support/native-telephony-harness.js';
import {
  createNativeStack,
  REPORT_GRACE_MS,
  startLiveCall,
} from './test-support/native-telephony-live-call.js';
import {
  inboxOf,
  reconciliationOfAttempt,
  resourceOf,
} from './test-support/native-telephony-queries.js';
import { createNativeScenario } from './test-support/native-telephony-scenario.js';
import { provisionNativeBudget } from './test-support/native-telephony-runner.js';
import { bookingTimeline } from './test-support/post-call-timelines.js';
import { meetingsOfLead, postCallReport } from './test-support/scheduling-agent-harness.js';
import { createControlledClock, SCHEDULING_TEST_NOW } from './test-support/scheduling-fixtures.js';

const tdb = await createDisposableTestDatabase('native-report-pipeline');

/**
 * B2-2 — relatório pós-chamada DURÁVEL: gravado antes do 2xx, processado com
 * lease e retentativa, idempotente, conferido contra a correlação da
 * credencial, recuperado pelo histórico quando falta — e o agente temporário
 * só é excluído depois disso.
 */
describe('B2-2 durable post-call report pipeline (simulated providers)', () => {
  let fx: DurableOutboundFixture;
  const clock = createControlledClock();
  const later = (ms: number) => clock.set(new Date(clock.now().getTime() + ms));

  beforeAll(async () => {
    fx = await createDurableOutboundFixture(tdb.db);
    await provisionNativeBudget(tdb.db, [fx.tenantA.organizationId]);
  });
  afterAll(async () => {
    await tdb.drop();
  });

  // 07:30 em São Paulo: dentro da janela de discagem e a mais de 1 h do primeiro horário (09:00).
  const START = new Date(SCHEDULING_TEST_NOW.getTime() - 30 * 60_000);

  async function live() {
    clock.set(START);
    const stack = createNativeStack(tdb.db, clock.now);
    const scenario = await createNativeScenario(tdb.db, {
      userId: fx.userId,
      organizationId: fx.tenantA.organizationId,
    });
    const call = await startLiveCall(tdb.db, { stack, scenario, clock: clock.now });
    return { stack, call };
  }

  async function bookThroughTools(call: Awaited<ReturnType<typeof live>>['call']) {
    expect(await call.status('in-progress')).toBe('APPLIED');
    const found = (await call.tool('scheduling.find_slots')) as {
      kind: 'RESULT';
      result: { listRevision: number };
    };
    expect(found).toMatchObject({ kind: 'RESULT', result: { status: 'OFFERED' } });
    const requested = await call.tool('scheduling.request_booking', {
      listRevision: found.result.listRevision,
      option: 1,
      leadConfirmation: 'Sim, pode marcar.',
    });
    expect(requested).toMatchObject({ kind: 'RESULT', result: { status: 'PENDING_CONFIRMATION' } });
    return found.result.listRevision;
  }

  it('end to end: tools → end of call → report stored before ACK → reconciled → meeting booked → agent deleted', async () => {
    const { stack, call } = await live();
    const listRevision = await bookThroughTools(call);
    expect(await call.status('completed')).toBe('APPLIED');
    expect(await call.tool('scheduling.find_slots')).toEqual({ kind: 'UNAUTHENTICATED' }); // revogada no fim
    const report = postCallReport(bookingTimeline({ listRevision }));
    expect(await call.report(report)).toMatchObject({ kind: 'STORED' }); // relatório ainda autenticado
    expect(await inboxOf(tdb.db, call.key)).toMatchObject([
      { status: 'PENDING', source: 'WEBHOOK' },
    ]);
    expect(stack.agents.deleted).toHaveLength(0);
    const summary = await stack.maintenance.runOnce();
    expect(summary).toMatchObject({ reportsProcessed: 1, agentsDeleted: 1 });
    expect(await reconciliationOfAttempt(tdb.db, call.key)).toMatchObject({ status: 'RECONCILED' });
    expect(
      await meetingsOfLead(tdb.db, call.key.organizationId, call.scenario.leadId),
    ).toHaveLength(1);
    expect((await resourceOf(tdb.db, call.key))!).toMatchObject({
      status: 'DELETED',
      providerSessionRef: call.sessionRef,
    });
    expect(stack.agents.deleted).toEqual([call.agentRef]);
  });

  it('redeliveries are idempotent; different content for the same call goes to review without overwriting', async () => {
    const { stack, call } = await live();
    const listRevision = await bookThroughTools(call);
    await call.status('completed');
    const report = postCallReport(bookingTimeline({ listRevision }));
    expect(await call.report(report)).toMatchObject({ kind: 'STORED' });
    expect(await call.report(report)).toMatchObject({ kind: 'DUPLICATE' });
    await stack.maintenance.runOnce();
    expect(
      await meetingsOfLead(tdb.db, call.key.organizationId, call.scenario.leadId),
    ).toHaveLength(1);
    const altered = postCallReport(bookingTimeline({ listRevision, reply: 'Não, obrigado.' }));
    expect(await call.report(altered)).toMatchObject({ kind: 'STORED' });
    await stack.maintenance.runOnce();
    expect(await reconciliationOfAttempt(tdb.db, call.key)).toMatchObject({
      status: 'NEEDS_REVIEW',
    }); // conteúdo diferente: revisão; a reunião confirmada fica;
    expect(
      await meetingsOfLead(tdb.db, call.key.organizationId, call.scenario.leadId),
    ).toHaveLength(1);
    expect((await inboxOf(tdb.db, call.key)).map((r) => r.status)).toEqual([
      'PROCESSED',
      'PROCESSED',
    ]);
  });

  it('a processor that dies mid-way leaves the report to another one after the lease (no loss, no double effect)', async () => {
    const { call } = await live();
    const listRevision = await bookThroughTools(call);
    await call.status('completed');
    await call.report(postCallReport(bookingTimeline({ listRevision })));
    const reconciliations = new DrizzlePostCallReconciliationService(tdb.db, { clock: clock.now });
    const deps = {
      db: tdb.db,
      codec: TEST_REPORT_CODEC,
      reconciliations,
      clock: clock.now,
      leaseMs: 60_000,
    };
    expect(
      await claimDueReports(tdb.db, {
        owner: 'dead',
        leaseMs: 60_000,
        limit: 10,
        now: clock.now(),
      }),
    ).toHaveLength(1);
    const survivor = new NativeReportProcessor({ ...deps, owner: 'survivor' });
    expect(await survivor.runOnce()).toBe(0); // lease ainda vale
    later(61_000);
    expect(await survivor.runOnce()).toBe(1);
    expect(
      await meetingsOfLead(tdb.db, call.key.organizationId, call.scenario.leadId),
    ).toHaveLength(1);
    expect(await inboxOf(tdb.db, call.key)).toMatchObject([
      { status: 'PROCESSED', processingAttempts: 2 },
    ]);
  });

  it('technical failures retry with backoff; exhausted ⇒ FAILED + human review (destination stays blocked)', async () => {
    const { call } = await live();
    await call.status('completed');
    await call.report(postCallReport(bookingTimeline({ listRevision: 1 })));
    const failing = { ingest: async () => Promise.reject(new TypeError('database down')) };
    const processor = new NativeReportProcessor({
      db: tdb.db,
      codec: TEST_REPORT_CODEC,
      reconciliations: failing,
      owner: 'p',
      clock: clock.now,
      maxAttempts: 2,
    });
    expect(await processor.runOnce()).toBe(1);
    expect(await inboxOf(tdb.db, call.key)).toMatchObject([
      { status: 'PENDING', lastError: 'TypeError' },
    ]);
    expect(await processor.runOnce()).toBe(0); // espera da retentativa
    later(31_000);
    expect(await processor.runOnce()).toBe(1);
    expect(await inboxOf(tdb.db, call.key)).toMatchObject([{ status: 'FAILED' }]);
    expect(await reconciliationOfAttempt(tdb.db, call.key)).toMatchObject({
      status: 'NEEDS_REVIEW',
      reviewReasons: ['REPORT_PROCESSING_FAILED'],
    });
  });

  it('a report that contradicts the credential correlation (other agent, second session) goes to review', async () => {
    const { stack, call } = await live();
    await call.status('completed');
    await call.report(postCallReport(bookingTimeline({ listRevision: 1 })), {
      agentRef: 'agent-of-someone-else',
    });
    await stack.maintenance.runOnce();
    expect((await reconciliationOfAttempt(tdb.db, call.key))!.reviewReasons).toContain(
      'REPORT_AGENT_MISMATCH',
    );
    const second = await live();
    await second.call.status('completed');
    await second.call.report(postCallReport([{ kind: 'AGENT', text: 'Olá' }]));
    await second.call.report(postCallReport([{ kind: 'AGENT', text: 'Oi' }]), {
      sessionRef: 'other-session',
    });
    await second.stack.maintenance.runOnce();
    expect((await reconciliationOfAttempt(tdb.db, second.call.key))!.reviewReasons).toContain(
      'REPORT_SESSION_MISMATCH',
    );
  });

  it('refuses unknown or foreign credentials uniformly', async () => {
    const { call } = await live();
    expect(await call.report(postCallReport([]), { token: 'x'.repeat(43) })).toEqual({
      kind: 'UNAUTHENTICATED',
    });
    expect(await call.report(postCallReport([]), { token: call.tokens.tool })).toEqual({
      kind: 'UNAUTHENTICATED',
    });
    expect(await call.tool('scheduling.find_slots', {}, call.tokens.report)).toEqual({
      kind: 'UNAUTHENTICATED',
    });
    expect(await call.status('completed', { token: call.tokens.tool })).toBe('UNAUTHENTICATED');
    expect(await call.status('completed', { callRef: `CA${'b'.repeat(32)}` })).toBe('MISMATCH');
    expect(await call.tool('catalog.search', {})).toEqual({ kind: 'UNAVAILABLE' });
  });

  it('missing report: the history is consulted BEFORE deleting the agent, and the recovered report is reconciled', async () => {
    const { stack, call } = await live();
    const listRevision = await bookThroughTools(call);
    await call.status('completed');
    await stack.maintenance.runOnce();
    expect(stack.agents.deleted).toHaveLength(0); // dentro da espera
    const raw = rawTestReport({
      sessionRef: call.sessionRef,
      agentRef: call.agentRef,
      report: postCallReport(bookingTimeline({ listRevision })),
    });
    stack.agents.history.set(call.agentRef, { kind: 'FOUND', rawReports: [raw] });
    later(REPORT_GRACE_MS + 1);
    const summary = await stack.maintenance.runOnce();
    expect(summary).toMatchObject({ reportsRecovered: 1, reportsProcessedAfterRecovery: 1 });
    expect(await inboxOf(tdb.db, call.key)).toMatchObject([
      { source: 'HISTORY', status: 'PROCESSED' },
    ]);
    expect(
      await meetingsOfLead(tdb.db, call.key.organizationId, call.scenario.leadId),
    ).toHaveLength(1);
    await stack.maintenance.runOnce();
    expect(stack.agents.deleted).toEqual([call.agentRef]);
  });

  it('no report until the deadline: human review, destination kept blocked, then the agent is released', async () => {
    const { stack, call } = await live();
    await call.status('completed');
    later(REPORT_GRACE_MS + 1);
    await stack.maintenance.runOnce();
    expect(stack.agents.deleted).toHaveLength(0);
    later(24 * 3_600_000);
    await stack.maintenance.runOnce();
    expect(await reconciliationOfAttempt(tdb.db, call.key)).toMatchObject({
      status: 'NEEDS_REVIEW',
    });
    expect((await reconciliationOfAttempt(tdb.db, call.key))!.reviewReasons).toContain(
      'REPORT_MISSING',
    );
    expect(await resourceOf(tdb.db, call.key)).toMatchObject({
      lastError: 'REPORT_RECOVERY_DEADLINE',
    });
    await stack.maintenance.runOnce();
    expect(stack.agents.deleted).toEqual([call.agentRef]);
  });

  it('unanswered call (signed status): reconciliation closed without effect and the agent released', async () => {
    const { stack, call } = await live();
    expect(await call.status('no-answer')).toBe('APPLIED');
    expect(await reconciliationOfAttempt(tdb.db, call.key)).toMatchObject({
      status: 'RECONCILED',
      reconciledBy: 'system:no-call',
    });
    await stack.maintenance.runOnce();
    expect(stack.agents.deleted).toEqual([call.agentRef]);
  });
});
