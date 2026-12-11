import { randomUUID } from 'node:crypto';
import type { DatabaseInstance } from '../client/connection.js';
import type { DialingGateOptions } from '../repositories/call-attempt-claims.js';
import { DrizzleCallAttemptRepository } from '../repositories/call-attempt-repository.js';
import { DurableGuardedOriginationRunner } from '../repositories/durable-guarded-origination-runner.js';
import { DurableOutboundOriginationRunner } from '../repositories/durable-outbound-origination-runner.js';
import type { NativeTelephonyOriginator } from '../repositories/native-telephony-originator.js';
import { DrizzleOutboundBudgetRepository } from '../repositories/outbound-budget-repository.js';
import type { NativeScenario } from './native-telephony-scenario.js';

/** B2-3 — orçamento, preparo da tentativa e runner durável da produção para os cenários nativos. */
export async function provisionNativeBudget(
  db: DatabaseInstance,
  organizationIds: readonly string[],
) {
  const budget = new DrizzleOutboundBudgetRepository(db);
  await budget.provisionGlobalLedger({
    currency: 'USD',
    allocatedBudgetMinorUnits: 10_000_000,
    maxConcurrentCalls: 500,
  });
  for (const organizationId of organizationIds) {
    await budget.provisionLedger({
      organizationId,
      allocatedBudgetMinorUnits: 1_000_000,
      currency: 'USD',
      maxConcurrentCalls: 50,
      maxDailyAttempts: 500,
      timezone: 'UTC',
    });
  }
}

export async function prepareNativeAttempt(
  db: DatabaseInstance,
  scenario: NativeScenario,
  now: Date,
) {
  const prepared = await new DrizzleCallAttemptRepository(db).prepareAttempt({
    organizationId: scenario.organizationId,
    jobId: scenario.jobId,
    attemptId: randomUUID(),
    correlationId: randomUUID(),
    intentEventId: randomUUID(),
    now,
  });
  if (prepared.kind !== 'PREPARED') throw new Error(prepared.reason);
  return { organizationId: scenario.organizationId, attemptId: prepared.record.attempt.id };
}

/** Runner durável com reserva de orçamento + originação nativa (como na composição). */
export function createNativeRunner(
  db: DatabaseInstance,
  input: {
    readonly originator: NativeTelephonyOriginator;
    readonly clock: () => Date;
    readonly dialing?: DialingGateOptions;
  },
) {
  const attempts = new DrizzleCallAttemptRepository(db);
  const runner = new DurableOutboundOriginationRunner({
    db,
    attempts,
    origination: input.originator,
    reconciliation: input.originator,
    ownerId: `native-test-${randomUUID().slice(0, 8)}`,
    leaseMs: 60_000,
    newEventId: randomUUID,
    now: input.clock,
    dialing: input.dialing ?? { required: true, defaultPolicy: null },
  });
  const guarded = new DurableGuardedOriginationRunner({
    runner,
    attempts,
    budget: new DrizzleOutboundBudgetRepository(db),
  });
  return { runner, guarded, attempts };
}
