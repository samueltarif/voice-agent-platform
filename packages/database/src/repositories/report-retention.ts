import { randomUUID } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { DatabaseInstance } from '../client/connection.js';
import { retentionHolds } from '../schema/provider-report-inbox.js';
import type { DatabaseExecutor } from './database-executor.js';

/**
 * D-06 (aprovação provisória D1–D7) — retenção do que o Grupo 2 guarda:
 * - corpo minimizado do relatório: 30 dias depois da reconciliação FINAL
 *   (`RECONCILED`); nunca antes; nunca com preservação ativa;
 * - exclusão por pedido do titular (procedimento manual seguro): apaga os
 *   corpos da tentativa, salvo preservação;
 * - todo expurgo entra no registro de exclusões (ids, sem conteúdo), que é
 *   REAPLICADO depois de uma restauração de backup.
 * Nada aqui toca supressões, reconciliações, barreiras de discagem ou o
 * estado das tentativas: expirar conteúdo nunca libera uma ligação.
 */
export const REPORT_BODY_CATEGORY = 'provider_report_body';
export const REPORT_BODY_RETENTION_MS = 30 * 86_400_000;

const NO_HOLD = sql`NOT EXISTS (SELECT 1 FROM retention_holds h
  WHERE h.organization_id = i.organization_id AND h.attempt_id = i.attempt_id
    AND h.released_at IS NULL)`;

async function purge(
  executor: DatabaseExecutor,
  input: { readonly where: ReturnType<typeof sql>; readonly reason: string; readonly now: Date },
): Promise<number> {
  const result = await executor.execute(sql`
    WITH purged AS (
      UPDATE provider_report_inbox i SET body = NULL, body_purged_at = ${input.now}
      WHERE i.body IS NOT NULL AND ${NO_HOLD} AND ${input.where}
      RETURNING i.id, i.organization_id)
    INSERT INTO data_deletion_log (id, organization_id, category, record_id, reason, deleted_at)
    SELECT gen_random_uuid(), organization_id, ${REPORT_BODY_CATEGORY}, id::text, ${input.reason}, ${input.now}
    FROM purged
    ON CONFLICT (category, record_id) DO NOTHING
    RETURNING record_id`);
  return result.rows.length;
}

export function purgeExpiredReportBodies(
  db: DatabaseInstance,
  input: { readonly now: Date; readonly retentionMs?: number },
): Promise<number> {
  const cutoff = new Date(input.now.getTime() - (input.retentionMs ?? REPORT_BODY_RETENTION_MS));
  const where = sql`EXISTS (SELECT 1 FROM post_call_reconciliations r
    WHERE r.organization_id = i.organization_id AND r.attempt_id = i.attempt_id
      AND r.status = 'RECONCILED' AND r.reconciled_at <= ${cutoff})
    AND i.status IN ('PROCESSED', 'FAILED')`;
  return purge(db, { where, reason: 'RETENTION_30D_AFTER_FINAL', now: input.now });
}

export type SubjectErasureResult =
  { readonly kind: 'ERASED'; readonly records: number } | { readonly kind: 'HELD' };

/** Pedido do titular (procedimento manual): só conteúdo; supressão e evidência mínima ficam. */
export async function eraseAttemptReportBodies(
  db: DatabaseInstance,
  input: { readonly organizationId: string; readonly attemptId: string; readonly now: Date },
): Promise<SubjectErasureResult> {
  const [hold] = await db
    .select({ id: retentionHolds.id })
    .from(retentionHolds)
    .where(
      and(
        eq(retentionHolds.organizationId, input.organizationId),
        eq(retentionHolds.attemptId, input.attemptId),
        isNull(retentionHolds.releasedAt),
      ),
    )
    .limit(1);
  if (hold) return { kind: 'HELD' };
  const where = sql`i.organization_id = ${input.organizationId} AND i.attempt_id = ${input.attemptId}
    AND i.status <> 'PROCESSING'`;
  const records = await purge(db, { where, reason: 'SUBJECT_REQUEST', now: input.now });
  return { kind: 'ERASED', records };
}

export async function placeRetentionHold(
  db: DatabaseInstance,
  input: {
    readonly organizationId: string;
    readonly attemptId: string;
    readonly reason: string;
    readonly createdBy: string;
    readonly now: Date;
  },
): Promise<string> {
  const id = randomUUID();
  await db.insert(retentionHolds).values({ id, ...input, createdAt: input.now });
  return id;
}

export async function releaseRetentionHold(
  db: DatabaseInstance,
  input: { readonly id: string; readonly releasedBy: string; readonly now: Date },
): Promise<boolean> {
  const released = await db
    .update(retentionHolds)
    .set({ releasedAt: input.now, releasedBy: input.releasedBy })
    .where(and(eq(retentionHolds.id, input.id), isNull(retentionHolds.releasedAt)))
    .returning({ id: retentionHolds.id });
  return released.length > 0;
}

/** Depois de restaurar um backup: reaplica o registro de exclusões antes de reabrir o acesso. */
export async function reapplyDeletionLog(db: DatabaseInstance): Promise<number> {
  const result = await db.execute(sql`
    UPDATE provider_report_inbox i SET body = NULL, body_purged_at = l.deleted_at
    FROM data_deletion_log l
    WHERE l.category = ${REPORT_BODY_CATEGORY} AND l.record_id = i.id::text AND i.body IS NOT NULL
    RETURNING i.id`);
  return result.rows.length;
}
