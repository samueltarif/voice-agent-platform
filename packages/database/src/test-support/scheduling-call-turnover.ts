import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import type { DatabaseInstance } from '../client/connection.js';
import { DrizzleCallAttemptRepository } from '../repositories/call-attempt-repository.js';
import { buildInternalAttemptEvent } from '../repositories/durable-attempt-event-factory.js';
import { callAttempts } from '../schema/call-attempts.js';
import { outboundCallJobs } from '../schema/outbound.js';
import { SCHEDULING_TEST_NOW } from './scheduling-fixtures.js';

/**
 * Grupo 2 (barreira universal): duas ligações simultâneas ao mesmo destino da
 * organização não existem. A ligação anterior do cenário é ENCERRADA pela
 * FSM (`CALL_CLOSED_CONFIRMED`) antes da nova — a sessão anterior continua
 * vinculada (o contexto aceita tentativa encerrada).
 */
export async function endPreviousCalls(
  db: DatabaseInstance,
  input: { readonly organizationId: string; readonly destinationPhone: string },
): Promise<void> {
  const live = await db
    .select({ id: callAttempts.id, jobId: callAttempts.jobId })
    .from(callAttempts)
    .innerJoin(outboundCallJobs, eq(outboundCallJobs.id, callAttempts.jobId))
    .where(
      and(
        eq(callAttempts.organizationId, input.organizationId),
        eq(outboundCallJobs.destinationPhone, input.destinationPhone),
        inArray(callAttempts.state, ['ORIGINATION_SENT', 'ORIGINATION_ACCEPTED']),
      ),
    );
  const attempts = new DrizzleCallAttemptRepository(db);
  for (const row of live) {
    const attempt = { id: row.id, organizationId: input.organizationId, jobId: row.jobId };
    const event = buildInternalAttemptEvent({
      attempt,
      type: 'CALL_CLOSED_CONFIRMED',
      eventId: randomUUID(),
      now: SCHEDULING_TEST_NOW,
    });
    await attempts.applyEvent({
      organizationId: input.organizationId,
      attemptId: row.id,
      event,
      now: SCHEDULING_TEST_NOW,
    });
  }
}
