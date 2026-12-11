import { createHash, randomUUID } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import type { SessionReportCodec } from '@voice-agent/contracts';
import type { DatabaseInstance } from '../client/connection.js';
import { providerReportInbox } from '../schema/provider-report-inbox.js';
import { telephonyAttemptResources } from '../schema/telephony-attempt-resources.js';
import { resolveNativeCredential } from './native-attempt-credentials.js';
import type { NativeResourceKey } from './native-resource-store.js';

/**
 * B2-2 — recepção DURÁVEL do relatório: credencial do relatório (por
 * tentativa) → cópia minimizada → linha na caixa de entrada (idempotente por
 * tenant + tentativa + digest) → commit → só então o 2xx. Nada é processado
 * aqui: o processador (lease + retentativa) faz a reconciliação.
 */
export type ReportIntakeResult =
  | { readonly kind: 'STORED' | 'DUPLICATE'; readonly inboxId: string | null }
  | { readonly kind: 'UNAUTHENTICATED' | 'INVALID_PAYLOAD' };

const digestOf = (body: Record<string, unknown>) =>
  createHash('sha256').update(JSON.stringify(body), 'utf8').digest('hex');

export async function storeReportInInbox(
  db: DatabaseInstance,
  input: {
    readonly key: NativeResourceKey;
    readonly body: Record<string, unknown>;
    readonly source: 'WEBHOOK' | 'HISTORY';
    readonly now: Date;
  },
): Promise<ReportIntakeResult> {
  const { key, body, now } = input;
  const serialized = JSON.stringify(body);
  const id = randomUUID();
  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(providerReportInbox)
      .values({
        id,
        ...key,
        source: input.source,
        digest: digestOf(body),
        body,
        bodyBytes: Buffer.byteLength(serialized, 'utf8'),
        receivedAt: now,
        nextAttemptAt: now,
      })
      .onConflictDoNothing()
      .returning({ id: providerReportInbox.id });
    const t = telephonyAttemptResources;
    await tx
      .update(t)
      .set({ reportReceivedAt: now, updatedAt: now })
      .where(
        and(
          eq(t.organizationId, key.organizationId),
          eq(t.attemptId, key.attemptId),
          isNull(t.reportReceivedAt),
        ),
      );
    return inserted.length > 0
      ? { kind: 'STORED', inboxId: id }
      : { kind: 'DUPLICATE', inboxId: null };
  });
}

export async function receiveNativeReport(
  db: DatabaseInstance,
  input: {
    readonly token: string | undefined;
    readonly rawBody: string;
    readonly codec: SessionReportCodec;
    readonly now: Date;
  },
): Promise<ReportIntakeResult> {
  const resource = await resolveNativeCredential(db, {
    kind: 'REPORT',
    token: input.token,
    now: input.now,
  });
  if (!resource) return { kind: 'UNAUTHENTICATED' };
  const body = input.codec.minimize(input.rawBody);
  if (!body) return { kind: 'INVALID_PAYLOAD' };
  const key = { organizationId: resource.organizationId, attemptId: resource.attemptId };
  return storeReportInInbox(db, { key, body, source: 'WEBHOOK', now: input.now });
}
