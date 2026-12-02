import { canonicalReadback, type PostCallEntry } from '@voice-agent/contracts';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DrizzlePostCallReconciliationService } from './repositories/post-call-reconciliation-service.js';
import { recordReport } from './repositories/post-call-record.js';
import { findSlots } from './repositories/scheduling-agent-offers.js';
import { DrizzleSchedulingAgentService } from './repositories/scheduling-agent-service.js';
import { DrizzleSchedulingSessionContextResolver } from './repositories/scheduling-session-context-resolver.js';
import { DrizzleSchedulingSlotRepository } from './repositories/scheduling-slot-repository.js';
import { createDisposableTestDatabase } from './test-support/disposable-test-database.js';
import {
  createDurableOutboundFixture,
  type DurableOutboundFixture,
} from './test-support/durable-outbound-fixtures.js';
import { closeAttempt, stateOf } from './test-support/post-call-audit-support.js';
import { bookingTimeline, SILENT_TIMELINE } from './test-support/post-call-timelines.js';
import {
  createAgentScenario,
  offerAndRequest,
  postCallAttemptOf,
  postCallReport,
  reconciliationOf,
} from './test-support/scheduling-agent-harness.js';
import { createControlledClock, SCHEDULING_TEST_NOW } from './test-support/scheduling-fixtures.js';

const tdb = await createDisposableTestDatabase('e2-reaudit184-r2');

/**
 * Segunda reauditoria Codex da PR #184 (HEAD `ab12171`) — os quatro
 * bloqueantes, nos cenários exatos do relatório: pergunta canônica citada
 * para outra finalidade e fuso com sinal trocado (1); opt-out tardio perdido
 * por queda logo após o 1º commit (3); `find_slots` devolvendo a lista em
 * cache ou descartando-a depois do selo (4). O bloqueante 2 é do adaptador
 * (`millis-session-report-adapter.test.ts`); o efeito de um histórico
 * incompleto no banco já é coberto pela suíte `scheduling-reaudit184`.
 */
describe('re-audit #184 round 2: exact scenarios', () => {
  let fx: DurableOutboundFixture;
  const clock = createControlledClock();
  const service = new DrizzleSchedulingAgentService(tdb.db, { clock: clock.now });
  const reports = new DrizzlePostCallReconciliationService(tdb.db, { clock: clock.now });
  const later = () => new Date(SCHEDULING_TEST_NOW.getTime() + 60 * 60_000);
  const OPT_OUT: PostCallEntry = { kind: 'LEAD', text: 'Não me ligue mais.' };
  const CANONICAL = canonicalReadback('2026-11-30T12:00:00.000Z', 'America/Sao_Paulo');

  beforeAll(async () => {
    fx = await createDurableOutboundFixture(tdb.db);
  });
  afterAll(async () => {
    await tdb.drop();
  });

  async function setup() {
    clock.set(SCHEDULING_TEST_NOW);
    const s = await createAgentScenario(tdb.db, { fx });
    const ids = { organizationId: s.scope.organizationId, attemptId: s.attemptId };
    return {
      ...s,
      key: { organizationId: s.scope.organizationId, sessionId: s.sessionId },
      attempt: await postCallAttemptOf(tdb.db, s),
      state: () => stateOf(tdb.db, s),
      endCall: () => closeAttempt(tdb.db, ids),
      pendingOptOut: async () => (await reconciliationOf(tdb.db, s.scope))?.optOutPendingAt ?? null,
    };
  }

  it('1: the canonical question quoted for another purpose, or with the offset sign flipped, books nothing', async () => {
    for (const readback of [
      `Diga sim se ouviu o exemplo. Isto não autoriza uma reserva: «${CANONICAL}»`,
      CANONICAL.replace('GMT-03:00', 'GMT+03:00'),
    ]) {
      const s = await setup();
      const { listRevision } = await offerAndRequest(service, s.scope);
      await s.endCall();
      const report = postCallReport(bookingTimeline({ listRevision, readback, reply: 'Sim.' }));
      expect(await reports.ingest(s.attempt, report)).toEqual({
        status: 'NEEDS_REVIEW',
        reasons: ['BOOKING_READBACK_NOT_EVIDENT'],
      });
      expect([readback, await s.state()]).toEqual([
        readback,
        {
          meetings: 0,
          intents: ['NEEDS_REVIEW:READBACK_NOT_EVIDENT'],
          reconciliation: { status: 'NEEDS_REVIEW', reasons: ['BOOKING_READBACK_NOT_EVIDENT'] },
          suppressions: 0,
          commercial: ['CREATED:NEW'],
          nextClaim: 'POST_CALL_RECONCILIATION_PENDING',
        },
      ]);
    }
  });

  /** Relatório ausente → revisão → decisão humana; depois o 1º relatório real, com opt-out. */
  async function resolvedMissingReport() {
    const s = await setup();
    await service.openReconciliation(s.scope);
    await s.endCall();
    clock.set(later());
    await reports.expireOverdue({ olderThanMinutes: 30 });
    expect(await reports.resolveReview({ ...s.key, userId: fx.userId })).toBe('RESOLVED');
    return s;
  }

  it('3: a crash right after the first commit of a late opt-out is resumed on re-delivery', async () => {
    const s = await resolvedMissingReport();
    const late = postCallReport([...SILENT_TIMELINE, OPT_OUT]);
    // "Queda": só a 1ª transação (registro do digest + pendência), sem a supressão.
    const step = await recordReport(tdb.db, { attempt: s.attempt, report: late, now: clock.now() });
    expect(step).toMatchObject({ kind: 'STOP', reason: 'REPORT_AFTER_RESOLUTION' });
    expect(await s.pendingOptOut()).not.toBeNull();
    expect(await reports.resolveReview({ ...s.key, userId: fx.userId })).toBe('OPT_OUT_PENDING');
    expect((await s.state()).suppressions).toBe(0);
    expect(await reports.ingest(s.attempt, late)).toEqual({
      status: 'DUPLICATE',
      reasons: ['NEEDS_REVIEW'],
    });
    expect(await s.pendingOptOut()).toBeNull();
    expect(await s.state()).toMatchObject({
      suppressions: 1,
      commercial: ['CREATED:NEW', 'OPT_OUT:DO_NOT_CALL'],
      nextClaim: 'JOB_REFUSED_SUPPRESSED',
    });
  });

  it('3: without any re-delivery, the pending opt-out is resumed by the expiry routine', async () => {
    const s = await resolvedMissingReport();
    const late = postCallReport([...SILENT_TIMELINE, OPT_OUT]);
    await recordReport(tdb.db, { attempt: s.attempt, report: late, now: clock.now() });
    expect(await reports.resolveReview({ ...s.key, userId: fx.userId })).toBe('OPT_OUT_PENDING');
    expect((await s.state()).nextClaim).toBe('POST_CALL_RECONCILIATION_PENDING');
    await reports.expireOverdue({ olderThanMinutes: 30 });
    expect(await s.pendingOptOut()).toBeNull();
    expect(await reports.resolveReview({ ...s.key, userId: fx.userId })).toBe('RESOLVED');
    expect(await s.state()).toMatchObject({ suppressions: 1, nextClaim: 'JOB_REFUSED_SUPPRESSED' });
  });

  it('3: the same holds on the normal path (first report, crash before the suppression)', async () => {
    const s = await setup();
    await service.openReconciliation(s.scope);
    await s.endCall();
    const report = postCallReport([...SILENT_TIMELINE, OPT_OUT]);
    expect(
      (await recordReport(tdb.db, { attempt: s.attempt, report, now: clock.now() })).kind,
    ).toBe('PROCESS');
    clock.set(later());
    await reports.expireOverdue({ olderThanMinutes: 30 });
    expect(await s.state()).toMatchObject({
      reconciliation: { status: 'NEEDS_REVIEW', reasons: ['REPORT_PROCESSING_INCOMPLETE'] },
      suppressions: 1,
      nextClaim: 'JOB_REFUSED_SUPPRESSED',
    });
  });

  /** `find_slots` com pausa determinística entre a pré-validação e a publicação/descarte. */
  async function pausedFindSlots(
    s: Awaited<ReturnType<typeof setup>>,
    inside: () => Promise<void>,
    empty = false,
  ) {
    const real = new DrizzleSchedulingSlotRepository(tdb.db);
    const paused = {
      offerSlots: async (input: Parameters<typeof real.offerSlots>[0]) => {
        const result = await real.offerSlots(input);
        await inside();
        return empty ? { kind: 'OFFERED', offers: [] } : result;
      },
    } as unknown as DrizzleSchedulingSlotRepository;
    const deps = {
      db: tdb.db,
      clock: clock.now,
      resolver: new DrizzleSchedulingSessionContextResolver(tdb.db),
      slots: paused,
    };
    return findSlots(deps, s.scope, {});
  }

  const listState = async (s: Awaited<ReturnType<typeof setup>>) => {
    const result = await tdb.db.execute(sql`SELECT state FROM scheduling_protocol_states
      WHERE organization_id = ${s.key.organizationId} AND session_id = ${s.key.sessionId}`);
    const state = (result.rows[0] as { state: { maxRevision: number; list: unknown } }).state;
    return { maxRevision: state.maxRevision, hasList: state.list !== null };
  };

  it('4: a second identical query never returns the cached list after the seal', async () => {
    const s = await setup();
    // Q2 passa pela pré-validação sem lista; Q1 publica; o relatório sela (sessão ainda ACTIVE).
    const result = await pausedFindSlots(s, async () => {
      expect((await service.findSlots(s.scope, {})).status).toBe('OFFERED');
      await reports.ingest(s.attempt, postCallReport(SILENT_TIMELINE));
    });
    expect(result).toMatchObject({ status: 'REFUSED', reason: 'SESSION_NOT_ACTIVE' });
    expect(await listState(s)).toEqual({ maxRevision: 1, hasList: true });
  });

  it('4: nor discards the list after the seal (void path)', async () => {
    const s = await setup();
    const result = await pausedFindSlots(
      s,
      async () => {
        expect((await service.findSlots(s.scope, {})).status).toBe('OFFERED');
        await reports.ingest(s.attempt, postCallReport(SILENT_TIMELINE));
      },
      true,
    );
    expect(result).toMatchObject({ status: 'REFUSED', reason: 'SESSION_NOT_ACTIVE' });
    expect(await listState(s)).toEqual({ maxRevision: 1, hasList: true });
  });
});
