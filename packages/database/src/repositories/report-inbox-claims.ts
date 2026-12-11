import { and, eq, sql } from 'drizzle-orm';
import type { DatabaseInstance } from '../client/connection.js';
import {
  providerReportInbox,
  type ProviderReportInboxEntity,
} from '../schema/provider-report-inbox.js';

/**
 * B2-2 — lease da caixa de entrada: `FOR UPDATE SKIP LOCKED` divide o
 * trabalho entre processadores; lease vencido (processo caiu no meio) volta
 * a ser elegível. O término exige o MESMO dono (fencing pelo `lease_owner`).
 */
export async function claimDueReports(
  db: DatabaseInstance,
  input: {
    readonly owner: string;
    readonly leaseMs: number;
    readonly limit: number;
    readonly now: Date;
  },
): Promise<ProviderReportInboxEntity[]> {
  const leaseUntil = new Date(input.now.getTime() + input.leaseMs);
  const result = await db.execute(sql`
    UPDATE provider_report_inbox SET status = 'PROCESSING', lease_owner = ${input.owner},
      lease_expires_at = ${leaseUntil}, processing_attempts = processing_attempts + 1
    WHERE id IN (
      SELECT id FROM provider_report_inbox
      WHERE (status = 'PENDING' AND next_attempt_at <= ${input.now})
         OR (status = 'PROCESSING' AND lease_expires_at <= ${input.now})
      ORDER BY received_at LIMIT ${input.limit} FOR UPDATE SKIP LOCKED)
    RETURNING id`);
  const ids = (result.rows as Array<{ id: string }>).map((row) => row.id);
  if (ids.length === 0) return [];
  return db
    .select()
    .from(providerReportInbox)
    .where(
      sql`${providerReportInbox.id} IN (${sql.join(
        ids.map((id) => sql`${id}`),
        sql`, `,
      )})`,
    );
}

export interface InboxCompletion {
  readonly status: 'PROCESSED' | 'PENDING' | 'FAILED';
  readonly resultStatus?: string | null;
  readonly resultReasons?: readonly string[];
  readonly lastError?: string | null;
  readonly nextAttemptAt?: Date;
}

/** Fecha a linha sob o lease do dono; `false` = outro processador assumiu (nada gravado). */
export async function completeInboxRow(
  db: DatabaseInstance,
  input: { readonly row: ProviderReportInboxEntity; readonly owner: string; readonly now: Date },
  completion: InboxCompletion,
): Promise<boolean> {
  const updated = await db
    .update(providerReportInbox)
    .set({
      status: completion.status,
      resultStatus: completion.resultStatus ?? null,
      resultReasons: [...(completion.resultReasons ?? [])],
      lastError: completion.lastError ?? null,
      leaseOwner: null,
      leaseExpiresAt: null,
      ...(completion.nextAttemptAt ? { nextAttemptAt: completion.nextAttemptAt } : {}),
      ...(completion.status === 'PROCESSED' ? { processedAt: input.now } : {}),
    })
    .where(
      and(
        eq(providerReportInbox.id, input.row.id),
        eq(providerReportInbox.leaseOwner, input.owner),
        eq(providerReportInbox.status, 'PROCESSING'),
      ),
    )
    .returning({ id: providerReportInbox.id });
  return updated.length > 0;
}
