import { and, eq, isNull } from 'drizzle-orm';
import type { SessionReportCodec } from '@voice-agent/contracts';
import type { DatabaseInstance } from '../client/connection.js';
import { callAttempts } from '../schema/call-attempts.js';
import type { ProviderReportInboxEntity } from '../schema/provider-report-inbox.js';
import {
  telephonyAttemptResources,
  type TelephonyAttemptResourceEntity,
} from '../schema/telephony-attempt-resources.js';
import { flagNativeReview } from './native-reconciliation-flags.js';
import { nativeResourceOf, updateNativeResource } from './native-resource-store.js';
import type { DrizzlePostCallReconciliationService } from './post-call-reconciliation-service.js';
import { claimDueReports, completeInboxRow, type InboxCompletion } from './report-inbox-claims.js';

/**
 * B2-2 — processamento recuperável da caixa de entrada. Para cada relatório:
 * confere a correlação (o relatório só CONFIRMA o que a credencial já
 * resolveu: mesmo agente exclusivo e uma única sessão do fornecedor), aplica
 * a reconciliação canônica (idempotente; conflito ⇒ revisão) e marca o
 * agente temporário para exclusão. Anomalia ⇒ revisão humana; erro técnico
 * ⇒ retentativa com espera crescente; esgotada ⇒ FAILED + revisão.
 */
export interface ReportProcessorDeps {
  readonly db: DatabaseInstance;
  readonly codec: SessionReportCodec;
  readonly reconciliations: Pick<DrizzlePostCallReconciliationService, 'ingest'>;
  readonly owner: string;
  readonly clock: () => Date;
  readonly leaseMs?: number;
  readonly maxAttempts?: number;
}

const BACKOFF_MS = [30_000, 120_000, 600_000, 1_800_000];

type Verdict = { readonly kind: 'REVIEW'; readonly reason: string } | { readonly kind: 'INGEST' };

async function bindProviderSession(
  db: DatabaseInstance,
  resource: TelephonyAttemptResourceEntity,
  sessionRef: string,
): Promise<boolean> {
  if (resource.providerSessionRef) return resource.providerSessionRef === sessionRef;
  const t = telephonyAttemptResources;
  const bound = await db
    .update(t)
    .set({ providerSessionRef: sessionRef })
    .where(
      and(
        eq(t.organizationId, resource.organizationId),
        eq(t.attemptId, resource.attemptId),
        isNull(t.providerSessionRef),
      ),
    )
    .returning({ ref: t.providerSessionRef });
  if (bound.length > 0) return true;
  const fresh = await nativeResourceOf(db, resource);
  return fresh?.providerSessionRef === sessionRef;
}

export class NativeReportProcessor {
  constructor(private readonly deps: ReportProcessorDeps) {}

  /** Uma rodada: devolve quantas linhas foram tratadas. */
  async runOnce(limit = 20): Promise<number> {
    const now = this.deps.clock();
    const rows = await claimDueReports(this.deps.db, {
      owner: this.deps.owner,
      leaseMs: this.deps.leaseMs ?? 60_000,
      limit,
      now,
    });
    for (const row of rows) await this.processSafely(row);
    return rows.length;
  }

  private async processSafely(row: ProviderReportInboxEntity): Promise<void> {
    let completion: InboxCompletion;
    try {
      completion = await this.process(row);
    } catch (error) {
      completion = await this.failure(row, error);
    }
    const now = this.deps.clock();
    await completeInboxRow(this.deps.db, { row, owner: this.deps.owner, now }, completion);
  }

  private async verdict(
    row: ProviderReportInboxEntity,
    resource: TelephonyAttemptResourceEntity | null,
  ): Promise<Verdict> {
    const body = row.body as Record<string, unknown> | null;
    const identity = body ? this.deps.codec.identity(body) : null;
    if (!resource) return { kind: 'REVIEW', reason: 'REPORT_RESOURCE_MISSING' };
    if (!identity) return { kind: 'REVIEW', reason: 'REPORT_UNREADABLE' };
    if (identity.agentRef && identity.agentRef !== resource.agentRef) {
      return { kind: 'REVIEW', reason: 'REPORT_AGENT_MISMATCH' };
    }
    const sameSession = await bindProviderSession(this.deps.db, resource, identity.sessionRef);
    return sameSession ? { kind: 'INGEST' } : { kind: 'REVIEW', reason: 'REPORT_SESSION_MISMATCH' };
  }

  private async process(row: ProviderReportInboxEntity): Promise<InboxCompletion> {
    const key = { organizationId: row.organizationId, attemptId: row.attemptId };
    const resource = await nativeResourceOf(this.deps.db, key);
    const verdict = await this.verdict(row, resource);
    if (verdict.kind === 'REVIEW') return this.review(row, verdict.reason);
    const report = this.deps.codec.normalize(row.body as Record<string, unknown>, row.receivedAt);
    if (!report) return this.review(row, 'REPORT_UNREADABLE');
    const [attempt] = await this.deps.db
      .select()
      .from(callAttempts)
      .where(
        and(
          eq(callAttempts.id, row.attemptId),
          eq(callAttempts.organizationId, row.organizationId),
        ),
      );
    if (!attempt?.callSessionId) return this.review(row, 'SESSION_NOT_BOUND');
    const result = await this.deps.reconciliations.ingest(
      {
        ...key,
        jobId: attempt.jobId,
        callSessionId: attempt.callSessionId,
        agentId: attempt.agentId,
        agentVersionId: attempt.agentVersionId,
      },
      report,
    );
    if (result.status === 'REJECTED') return this.review(row, 'REPORT_REJECTED');
    await this.releaseAgent(resource!);
    return { status: 'PROCESSED', resultStatus: result.status, resultReasons: result.reasons };
  }

  /** Relatório obtido: o agente temporário pode ser excluído (credencial das ferramentas já inútil). */
  private async releaseAgent(resource: TelephonyAttemptResourceEntity): Promise<void> {
    if (['DELETE_PENDING', 'DELETED', 'NO_CALL'].includes(resource.status)) return;
    const now = this.deps.clock();
    await updateNativeResource(this.deps.db, resource, {
      changes: {
        status: 'DELETE_PENDING',
        deleteAfter: now,
        toolCredentialRevokedAt: resource.toolCredentialRevokedAt ?? now,
      },
      now,
    });
  }

  private async review(row: ProviderReportInboxEntity, reason: string): Promise<InboxCompletion> {
    const key = { organizationId: row.organizationId, attemptId: row.attemptId };
    await this.deps.db.transaction((tx) => flagNativeReview(tx, key, reason));
    return { status: 'PROCESSED', resultStatus: 'NEEDS_REVIEW', resultReasons: [reason] };
  }

  private async failure(row: ProviderReportInboxEntity, error: unknown): Promise<InboxCompletion> {
    const lastError = error instanceof Error ? error.name : 'UNKNOWN_ERROR';
    if (row.processingAttempts < (this.deps.maxAttempts ?? 5)) {
      const wait = BACKOFF_MS[Math.min(row.processingAttempts - 1, BACKOFF_MS.length - 1)]!;
      return {
        status: 'PENDING',
        lastError,
        nextAttemptAt: new Date(this.deps.clock().getTime() + wait),
      };
    }
    const reviewed = await this.review(row, 'REPORT_PROCESSING_FAILED').catch(() => null);
    return { status: 'FAILED', lastError, resultReasons: reviewed?.resultReasons ?? [] };
  }
}
