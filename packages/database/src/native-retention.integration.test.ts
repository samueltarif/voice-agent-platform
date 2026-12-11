import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  eraseAttemptReportBodies,
  placeRetentionHold,
  purgeExpiredReportBodies,
  reapplyDeletionLog,
  releaseRetentionHold,
} from './repositories/report-retention.js';
import { createDisposableTestDatabase } from './test-support/disposable-test-database.js';
import {
  createDurableOutboundFixture,
  type DurableOutboundFixture,
} from './test-support/durable-outbound-fixtures.js';
import { createNativeStack, startLiveCall } from './test-support/native-telephony-live-call.js';
import { inboxOf, reconciliationOfAttempt } from './test-support/native-telephony-queries.js';
import { createNativeScenario } from './test-support/native-telephony-scenario.js';
import { provisionNativeBudget } from './test-support/native-telephony-runner.js';
import { postCallReport, suppressionsOf } from './test-support/scheduling-agent-harness.js';
import { createControlledClock, SCHEDULING_TEST_NOW } from './test-support/scheduling-fixtures.js';

const tdb = await createDisposableTestDatabase('native-retention');
const DAY = 86_400_000;

/**
 * D-06 (aprovação provisória D1–D7) — retenção do que o Grupo 2 guarda: corpo
 * minimizado expira 30 dias depois da reconciliação FINAL, preservação
 * bloqueia, pedido do titular apaga conteúdo, o registro de exclusões é
 * reaplicado depois de uma restauração — e NADA disso libera uma ligação.
 */
describe('D-06 retention of native report content', () => {
  let fx: DurableOutboundFixture;
  const clock = createControlledClock();

  beforeAll(async () => {
    fx = await createDurableOutboundFixture(tdb.db);
    await provisionNativeBudget(tdb.db, [fx.tenantA.organizationId]);
  });
  afterAll(async () => {
    await tdb.drop();
  });

  /** Ligação com pedido de opt-out, reconciliada (supressão aplicada). */
  async function optedOutCall() {
    clock.set(SCHEDULING_TEST_NOW);
    const stack = createNativeStack(tdb.db, clock.now);
    const scenario = await createNativeScenario(tdb.db, {
      userId: fx.userId,
      organizationId: fx.tenantA.organizationId,
    });
    const call = await startLiveCall(tdb.db, { stack, scenario, clock: clock.now });
    await call.status('in-progress');
    expect(
      await call.tool('lead.record_opt_out', { leadPhrase: 'Não me ligue mais.' }),
    ).toMatchObject({ kind: 'RESULT' });
    await call.status('completed');
    await call.report(
      postCallReport([
        { kind: 'AGENT', text: 'Olá! Aqui é a assistente virtual de teste.' },
        { kind: 'LEAD', text: 'Não me ligue mais.' },
        {
          kind: 'TOOL_CALL',
          toolName: 'lead.record_opt_out',
          arguments: { leadPhrase: 'Não me ligue mais.' },
        },
        { kind: 'AGENT', text: 'Entendido. Obrigada.' },
      ]),
    );
    await stack.maintenance.runOnce();
    expect(await reconciliationOfAttempt(tdb.db, call.key)).toMatchObject({ status: 'RECONCILED' });
    return { stack, call, scenario };
  }

  const bodies = async (key: Parameters<typeof inboxOf>[1]) =>
    (await inboxOf(tdb.db, key)).map((r) => r.body !== null);

  it('purges the minimised body only 30 days after the FINAL reconciliation; suppression and barrier stay', async () => {
    const { stack, call, scenario } = await optedOutCall();
    const phone = scenario.phone;
    expect(await suppressionsOf(tdb.db, call.key.organizationId, phone)).toBe(1);
    expect(
      await purgeExpiredReportBodies(tdb.db, { now: new Date(clock.now().getTime() + 29 * DAY) }),
    ).toBe(0);
    expect(await bodies(call.key)).toEqual([true]);
    expect(
      await purgeExpiredReportBodies(tdb.db, { now: new Date(clock.now().getTime() + 31 * DAY) }),
    ).toBe(1);
    const [row] = await inboxOf(tdb.db, call.key);
    expect(row).toMatchObject({ body: null, digest: expect.stringMatching(/^[0-9a-f]{64}$/) });
    const log = await tdb.db.execute(
      sql`SELECT category, reason FROM data_deletion_log WHERE record_id = ${row!.id}`,
    );
    expect(log.rows).toEqual([
      { category: 'provider_report_body', reason: 'RETENTION_30D_AFTER_FINAL' },
    ]);
    // Expirar conteúdo nunca libera uma ligação: o destino continua suprimido.
    expect(await suppressionsOf(tdb.db, call.key.organizationId, phone)).toBe(1);
    expect(await reconciliationOfAttempt(tdb.db, call.key)).toMatchObject({ status: 'RECONCILED' });
    // O banco recusa até criar um novo job para o destino suprimido.
    await expect(newJob(scenario)).rejects.toThrow();
    expect(stack.pstn.placed).toHaveLength(1);
  });

  it('a preservation hold blocks expiry and subject erasure until released', async () => {
    const { call } = await optedOutCall();
    const hold = await placeRetentionHold(tdb.db, {
      ...call.key,
      reason: 'Disputa comercial aberta',
      createdBy: 'usr-operador',
      now: clock.now(),
    });
    expect(
      await purgeExpiredReportBodies(tdb.db, { now: new Date(clock.now().getTime() + 40 * DAY) }),
    ).toBe(0);
    expect(await eraseAttemptReportBodies(tdb.db, { ...call.key, now: clock.now() })).toEqual({
      kind: 'HELD',
    });
    expect(
      await releaseRetentionHold(tdb.db, {
        id: hold,
        releasedBy: 'usr-operador',
        now: clock.now(),
      }),
    ).toBe(true);
    expect(await eraseAttemptReportBodies(tdb.db, { ...call.key, now: clock.now() })).toEqual({
      kind: 'ERASED',
      records: 1,
    });
    expect(await bodies(call.key)).toEqual([false]);
    expect(await suppressionsOf(tdb.db, call.key.organizationId, call.scenario.phone)).toBe(1);
  });

  it('re-applies the deletion log after a backup restore brings content back', async () => {
    const { call } = await optedOutCall();
    await eraseAttemptReportBodies(tdb.db, { ...call.key, now: clock.now() });
    await tdb.db
      .execute(sql`UPDATE provider_report_inbox SET body = '{"restored":true}'::jsonb, body_purged_at = NULL
      WHERE organization_id = ${call.key.organizationId} AND attempt_id = ${call.key.attemptId}`);
    expect(await bodies(call.key)).toEqual([true]);
    expect(await reapplyDeletionLog(tdb.db)).toBeGreaterThanOrEqual(1);
    expect(await bodies(call.key)).toEqual([false]);
  });

  async function newJob(
    scenario: Awaited<ReturnType<typeof optedOutCall>>['scenario'],
  ): Promise<string> {
    const { DrizzleOutboundRepository } = await import('./repositories/outbound-repository.js');
    const job = await new DrizzleOutboundRepository(tdb.db).createJob({
      organizationId: scenario.organizationId,
      campaignId: scenario.campaignId,
      agentId: scenario.agentId,
      agentVersionId: scenario.agentVersionId,
      destinationPhone: scenario.phone,
      idempotencyKey: `retention-${Date.now()}-${Math.random()}`,
      maxAttempts: 3,
    });
    return job.id;
  }
});
