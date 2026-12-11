import { createHash } from 'node:crypto';
import type { DatabaseInstance } from '../client/connection.js';
import { callAttempts } from '../schema/call-attempts.js';
import { and, eq } from 'drizzle-orm';
import { DrizzleCallAttemptRepository } from './call-attempt-repository.js';
import { buildInternalAttemptEvent } from './durable-attempt-event-factory.js';
import { resolveNativeCredential, revokeToolCredential } from './native-attempt-credentials.js';
import { closeNativeReconciliationWithoutCall } from './native-reconciliation-flags.js';
import { updateNativeResource } from './native-resource-store.js';
import { advanceNativeSession } from './native-session-lifecycle.js';
import type { TelephonyAttemptResourceEntity } from '../schema/telephony-attempt-resources.js';

/**
 * B2-3 — status da chamada (Twilio), já com a assinatura validada pela
 * borda HTTP. A tentativa vem SÓ do token de status por tentativa; o
 * `CallSid` tem de coincidir com o gravado (ou é fixado, se a resposta da
 * criação se perdeu — a entrega é assinada e traz o token da tentativa).
 *
 * Fim da chamada: tentativa `CLOSED` (vinculando a sessão, se faltava),
 * credencial das ferramentas revogada, prazo de recuperação do relatório.
 * Não atendida (sem conversa, provado pela Twilio): reconciliação fechada
 * sem efeito e agente liberado para exclusão.
 */
export interface NativeCallStatusInput {
  readonly token: string | undefined;
  readonly callRef: string;
  readonly finished: boolean;
  readonly answered: boolean;
  readonly status: string;
  readonly rawBody: string;
  readonly now: Date;
  /** Espera pelo relatório depois do fim, antes de consultar o histórico. */
  readonly reportGraceMs: number;
  /** Nome do provedor de telefonia (proveniência do evento). */
  readonly provider: string;
}

export type NativeCallStatusResult = 'APPLIED' | 'IGNORED' | 'UNAUTHENTICATED' | 'MISMATCH';

const sha256 = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');

/** `event_id` determinístico (UUID v8) por chamada + status: reentrega = duplicada. */
function statusEventId(callRef: string, status: string): string {
  const h = sha256(`native-status|${callRef}|${status}`);
  const variant = ((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

async function closeAttempt(
  db: DatabaseInstance,
  resource: TelephonyAttemptResourceEntity,
  input: NativeCallStatusInput,
): Promise<void> {
  const key = { organizationId: resource.organizationId, attemptId: resource.attemptId };
  const [attempt] = await db
    .select({ jobId: callAttempts.jobId, sessionId: callAttempts.callSessionId })
    .from(callAttempts)
    .where(
      and(eq(callAttempts.id, key.attemptId), eq(callAttempts.organizationId, key.organizationId)),
    );
  if (!attempt) return;
  const event = buildInternalAttemptEvent({
    attempt: { id: key.attemptId, organizationId: key.organizationId, jobId: attempt.jobId },
    type: 'CALL_CLOSED_CONFIRMED',
    eventId: statusEventId(input.callRef, 'closed'),
    now: input.now,
    extra: attempt.sessionId ? {} : { callSessionId: resource.sessionId },
  });
  await new DrizzleCallAttemptRepository(db).applyEvent({
    ...key,
    event,
    now: input.now,
    origin: {
      provider: input.provider,
      providerEventId: null,
      providerCallId: input.callRef,
      payloadHash: sha256(input.rawBody),
    },
  });
}

async function markEnded(
  db: DatabaseInstance,
  resource: TelephonyAttemptResourceEntity,
  input: NativeCallStatusInput,
): Promise<void> {
  const key = { organizationId: resource.organizationId, attemptId: resource.attemptId };
  const ended = !['DELETE_PENDING', 'DELETED', 'NO_CALL'].includes(resource.status);
  await db.transaction(async (tx) => {
    await revokeToolCredential(tx, key, input.now);
    if (!input.answered) await closeNativeReconciliationWithoutCall(tx, key, input.now);
    if (!ended) return;
    const status = input.answered ? 'CALL_ENDED' : 'DELETE_PENDING';
    await updateNativeResource(tx, key, {
      changes: {
        status,
        callRef: input.callRef,
        callEndedAt: input.now,
        reportDeadlineAt: new Date(input.now.getTime() + input.reportGraceMs),
        ...(status === 'DELETE_PENDING' ? { deleteAfter: input.now } : {}),
      },
      now: input.now,
    });
  });
}

/** Status intermediário: atendida ⇒ sessão ACTIVE; os demais não mudam nada. */
async function progressed(
  db: DatabaseInstance,
  resource: TelephonyAttemptResourceEntity,
  input: NativeCallStatusInput,
): Promise<NativeCallStatusResult> {
  if (!input.answered) return 'IGNORED';
  const session = { organizationId: resource.organizationId, sessionId: resource.sessionId };
  await advanceNativeSession(db, { ...session, target: 'ACTIVE', now: input.now });
  return 'APPLIED';
}

export async function applyNativeCallStatus(
  db: DatabaseInstance,
  input: NativeCallStatusInput,
): Promise<NativeCallStatusResult> {
  const resource = await resolveNativeCredential(db, {
    kind: 'STATUS',
    token: input.token,
    now: input.now,
  });
  if (!resource) return 'UNAUTHENTICATED';
  if (resource.callRef && resource.callRef !== input.callRef) return 'MISMATCH';
  const key = { organizationId: resource.organizationId, attemptId: resource.attemptId };
  // Resposta da criação perdida: a entrega assinada, com o token da tentativa, fixa o `CallSid`.
  if (!resource.callRef) {
    await updateNativeResource(db, key, { changes: { callRef: input.callRef }, now: input.now });
  }
  if (!input.finished) return progressed(db, resource, input);
  const session = { organizationId: key.organizationId, sessionId: resource.sessionId };
  await closeAttempt(db, resource, input);
  await markEnded(db, resource, input);
  const target = input.answered ? 'ENDED' : 'FAILED';
  await advanceNativeSession(db, { ...session, target, now: input.now });
  return 'APPLIED';
}
