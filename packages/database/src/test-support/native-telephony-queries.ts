import { and, eq } from 'drizzle-orm';
import type { DatabaseInstance } from '../client/connection.js';
import { callAttempts } from '../schema/call-attempts.js';
import { outboundBudgetReservations } from '../schema/outbound-budget-reservations.js';
import { postCallReconciliations } from '../schema/post-call-reconciliations.js';
import { providerReportInbox } from '../schema/provider-report-inbox.js';
import { telephonyAttemptResources } from '../schema/telephony-attempt-resources.js';

/** Leituras de verificação dos testes da telefonia nativa (por tenant + tentativa). */
export interface AttemptKey {
  readonly organizationId: string;
  readonly attemptId: string;
}

export async function attemptOf(db: DatabaseInstance, key: AttemptKey) {
  const [row] = await db
    .select()
    .from(callAttempts)
    .where(
      and(eq(callAttempts.id, key.attemptId), eq(callAttempts.organizationId, key.organizationId)),
    );
  return row!;
}

export async function resourceOf(db: DatabaseInstance, key: AttemptKey) {
  const t = telephonyAttemptResources;
  const [row] = await db
    .select()
    .from(t)
    .where(and(eq(t.organizationId, key.organizationId), eq(t.attemptId, key.attemptId)));
  return row ?? null;
}

export async function reconciliationOfAttempt(db: DatabaseInstance, key: AttemptKey) {
  const r = postCallReconciliations;
  const [row] = await db
    .select()
    .from(r)
    .where(and(eq(r.organizationId, key.organizationId), eq(r.attemptId, key.attemptId)));
  return row ?? null;
}

export async function reservationOf(db: DatabaseInstance, key: AttemptKey) {
  const r = outboundBudgetReservations;
  const [row] = await db
    .select({ status: r.status })
    .from(r)
    .where(and(eq(r.organizationId, key.organizationId), eq(r.attemptId, key.attemptId)));
  return row?.status ?? null;
}

export function inboxOf(db: DatabaseInstance, key: AttemptKey) {
  const i = providerReportInbox;
  return db
    .select()
    .from(i)
    .where(and(eq(i.organizationId, key.organizationId), eq(i.attemptId, key.attemptId)));
}
