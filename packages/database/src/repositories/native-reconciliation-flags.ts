import { and, eq, isNull, sql } from 'drizzle-orm';
import { postCallReconciliations } from '../schema/post-call-reconciliations.js';
import type { DatabaseExecutor } from './database-executor.js';
import {
  ensureReconciliation,
  reconciliationByAttempt,
  updateReconciliationByAttempt,
} from './post-call-reconciliation-store.js';
import { leadIdForPhone } from './scheduling-agent-opt-out.js';

/**
 * B2-2/B2-3 — a reconciliação pós-chamada da tentativa nativa nasce JUNTO
 * com a sessão (antes de discar): o destino fica ocupado até o relatório ser
 * reconciliado ou um humano decidir — independentemente das ferramentas
 * publicadas (barreira universal). Só a PROVA de que nada foi discado a fecha
 * automaticamente; anomalias a levam para revisão (nunca a liberam).
 */
export interface NativeAttemptKey {
  readonly organizationId: string;
  readonly attemptId: string;
}

export async function openNativeReconciliation(
  tx: DatabaseExecutor,
  input: NativeAttemptKey & {
    readonly sessionId: string;
    readonly phoneE164: string;
    readonly now: Date;
  },
): Promise<void> {
  const leadId = await leadIdForPhone(tx, input);
  await ensureReconciliation(tx, input, { phoneE164: input.phoneE164, leadId, now: input.now });
}

/**
 * Anomalias de CORRELAÇÃO (outro agente, segunda sessão no agente exclusivo)
 * reabrem para revisão até uma reconciliação fechada: o destino volta a
 * ficar bloqueado; nenhum efeito comercial é desfeito.
 */
const REOPENING_REASONS = new Set(['REPORT_AGENT_MISMATCH', 'REPORT_SESSION_MISMATCH']);

/** Revisão humana com motivo (idempotente). */
export async function flagNativeReview(
  tx: DatabaseExecutor,
  key: NativeAttemptKey,
  reason: string,
): Promise<boolean> {
  const row = await reconciliationByAttempt(tx, key, true);
  if (!row || (row.status === 'RECONCILED' && !REOPENING_REASONS.has(reason))) return false;
  if (row.status === 'NEEDS_REVIEW' && row.reviewReasons.includes(reason)) return true;
  await updateReconciliationByAttempt(tx, row, {
    status: 'NEEDS_REVIEW',
    reviewReasons: [...new Set([...row.reviewReasons, reason])],
    reconciledAt: null,
    reconciledBy: null,
  });
  return true;
}

/**
 * Nada foi discado (prova local: a Twilio não foi chamada, recusou, ou não
 * conhece o `CallSid`): fecha a reconciliação SEM efeito comercial — só se
 * ainda aguarda relatório e nenhuma ferramenta deixou rastro.
 */
export async function closeNativeReconciliationWithoutCall(
  tx: DatabaseExecutor,
  key: NativeAttemptKey,
  now: Date,
): Promise<void> {
  const r = postCallReconciliations;
  await tx
    .update(r)
    .set({
      status: 'RECONCILED',
      reconciledAt: now,
      reconciledBy: 'system:no-call',
      updatedAt: now,
      version: sql`${r.version} + 1`,
    })
    .where(
      and(
        eq(r.organizationId, key.organizationId),
        eq(r.attemptId, key.attemptId),
        eq(r.status, 'AWAITING_REPORT'),
        isNull(r.reportDigest),
        isNull(r.optOutToolAt),
        isNull(r.proposedOutcome),
        sql`NOT EXISTS (SELECT 1 FROM booking_intents b
          WHERE b.organization_id = ${key.organizationId} AND b.attempt_id = ${key.attemptId})`,
      ),
    );
}
