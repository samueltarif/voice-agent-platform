import type { ConversationAgentProviderPort, PstnCallProviderPort } from '@voice-agent/contracts';
import type { DatabaseInstance } from '../client/connection.js';
import type { TelephonyAttemptResourceEntity } from '../schema/telephony-attempt-resources.js';
import { revokeToolCredential } from './native-attempt-credentials.js';
import { nativeResourcesInStatus, updateNativeResource } from './native-resource-store.js';

/**
 * B2-3 — limpeza dos agentes temporários (idempotente, com registro):
 * - `DELETE_PENDING` vencido ⇒ exclusão no fornecedor (404 = já excluído);
 * - órfãos (`PREPARED`/`AGENT_UNKNOWN` parados: queda ou criação sem
 *   resposta) ⇒ busca por nome exato e exclusão; busca indisponível fica
 *   registrada para o procedimento manual;
 * - chamada sem status final além do limite ⇒ consulta à Twilio; terminada
 *   ou inexistente ⇒ `CALL_ENDED` (a recuperação do relatório segue).
 */
export interface AgentCleanupDeps {
  readonly db: DatabaseInstance;
  readonly agents: ConversationAgentProviderPort;
  readonly pstn: PstnCallProviderPort;
  readonly clock: () => Date;
  readonly orphanAfterMs: number;
  readonly staleCallAfterMs: number;
}

const keyOf = (r: TelephonyAttemptResourceEntity) => ({
  organizationId: r.organizationId,
  attemptId: r.attemptId,
});

async function deleteAll(deps: AgentCleanupDeps, refs: readonly string[]): Promise<boolean> {
  let allGone = true;
  for (const ref of refs) {
    const result = await deps.agents.deleteAgent(ref);
    if (result === 'FAILED') allGone = false;
  }
  return allGone;
}

async function finish(
  deps: AgentCleanupDeps,
  resource: TelephonyAttemptResourceEntity,
  gone: boolean,
) {
  const now = deps.clock();
  const changes = gone
    ? { status: 'DELETED', deletedAt: now, lastError: resource.lastError }
    : { deleteAttempts: resource.deleteAttempts + 1, lastError: 'AGENT_DELETE_FAILED' };
  await updateNativeResource(deps.db, keyOf(resource), { changes, now });
}

export async function deletePendingAgents(deps: AgentCleanupDeps, limit = 20): Promise<number> {
  const now = deps.clock();
  const rows = await nativeResourcesInStatus(deps.db, {
    statuses: ['DELETE_PENDING'],
    before: now,
    limit,
  });
  const due = rows.filter((r) => !r.deleteAfter || r.deleteAfter <= now);
  for (const resource of due) {
    await finish(
      deps,
      resource,
      await deleteAll(deps, resource.agentRef ? [resource.agentRef] : []),
    );
  }
  return due.length;
}

export async function sweepOrphanAgents(deps: AgentCleanupDeps, limit = 20): Promise<number> {
  const now = deps.clock();
  const before = new Date(now.getTime() - deps.orphanAfterMs);
  const rows = await nativeResourcesInStatus(deps.db, {
    statuses: ['PREPARED', 'AGENT_UNKNOWN'],
    before,
    limit,
  });
  for (const resource of rows) {
    const found = await deps.agents.findAgentsByName(resource.agentName);
    if (found.kind === 'UNAVAILABLE') {
      const changes = { lastError: 'ORPHAN_LOOKUP_UNAVAILABLE' };
      await updateNativeResource(deps.db, keyOf(resource), { changes, now });
      continue;
    }
    await deps.db.transaction((tx) => revokeToolCredential(tx, keyOf(resource), now));
    await finish(deps, resource, await deleteAll(deps, found.agentRefs));
  }
  return rows.length;
}

export async function settleStaleCalls(deps: AgentCleanupDeps, limit = 20): Promise<number> {
  const now = deps.clock();
  const before = new Date(now.getTime() - deps.staleCallAfterMs);
  const rows = await nativeResourcesInStatus(deps.db, { statuses: ['CALL_PLACED'], before, limit });
  let settled = 0;
  for (const resource of rows.filter((r) => r.callRef)) {
    const call = await deps.pstn.lookupCall(resource.callRef!);
    const over = call.kind === 'NOT_FOUND' || (call.kind === 'EXISTS' && call.finished);
    if (!over) continue;
    await deps.db.transaction(async (tx) => {
      await revokeToolCredential(tx, keyOf(resource), now);
      await updateNativeResource(tx, keyOf(resource), {
        changes: { status: 'CALL_ENDED', callEndedAt: now, reportDeadlineAt: now },
        now,
      });
    });
    settled += 1;
  }
  return settled;
}
