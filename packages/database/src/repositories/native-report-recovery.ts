import type { ConversationAgentProviderPort, SessionReportCodec } from '@voice-agent/contracts';
import type { DatabaseInstance } from '../client/connection.js';
import type { TelephonyAttemptResourceEntity } from '../schema/telephony-attempt-resources.js';
import { flagNativeReview } from './native-reconciliation-flags.js';
import { nativeResourcesInStatus, updateNativeResource } from './native-resource-store.js';
import { storeReportInInbox } from './report-inbox-intake.js';

/**
 * B2-2 — relatório AUSENTE: depois da espera, o histórico do agente exclusivo
 * é consultado e cada sessão encontrada entra na MESMA caixa de entrada
 * (origem `HISTORY`; o processador confere a correlação e a reconciliação
 * deduplica pelo conteúdo). Isso acontece ANTES de qualquer exclusão do
 * agente. Vencida a janela sem relatório: revisão humana `REPORT_MISSING`
 * (o destino continua bloqueado) e só então o agente é liberado — com o
 * prazo registrado no recurso.
 */
export interface ReportRecoveryDeps {
  readonly db: DatabaseInstance;
  readonly agents: ConversationAgentProviderPort;
  readonly codec: SessionReportCodec;
  readonly clock: () => Date;
  /** Intervalo mínimo entre consultas ao histórico do mesmo agente. */
  readonly checkIntervalMs: number;
}

const WAITING = ['CALL_ENDED', 'CALL_PLACED', 'AGENT_CREATED'];

function waitedEnough(
  resource: TelephonyAttemptResourceEntity,
  deps: ReportRecoveryDeps,
  now: Date,
) {
  const waitUntil = resource.reportDeadlineAt ?? resource.toolCredentialExpiresAt;
  if (now < waitUntil) return false;
  const last = resource.historyCheckedAt?.getTime() ?? 0;
  return now.getTime() - last >= deps.checkIntervalMs;
}

function isDue(resource: TelephonyAttemptResourceEntity, deps: ReportRecoveryDeps, now: Date) {
  if (resource.reportReceivedAt || !resource.agentRef) return false;
  return resource.reportCredentialExpiresAt <= now || waitedEnough(resource, deps, now);
}

async function recoverOne(
  deps: ReportRecoveryDeps,
  resource: TelephonyAttemptResourceEntity,
  now: Date,
): Promise<'RECOVERED' | 'MISSING' | 'WAITING'> {
  const key = { organizationId: resource.organizationId, attemptId: resource.attemptId };
  const history = await deps.agents.fetchSessionHistory(resource.agentRef!);
  const bodies = history.kind === 'FOUND' ? history.rawReports.map(deps.codec.minimize) : [];
  for (const body of bodies) {
    if (body) await storeReportInInbox(deps.db, { key, body, source: 'HISTORY', now });
  }
  const checks = { historyCheckedAt: now, historyChecks: resource.historyChecks + 1 };
  if (bodies.some(Boolean)) {
    await updateNativeResource(deps.db, key, { changes: checks, now });
    return 'RECOVERED';
  }
  if (resource.reportCredentialExpiresAt > now) {
    await updateNativeResource(deps.db, key, { changes: checks, now });
    return 'WAITING';
  }
  await deps.db.transaction(async (tx) => {
    await flagNativeReview(tx, key, 'REPORT_MISSING');
    await updateNativeResource(tx, key, {
      changes: {
        ...checks,
        status: 'DELETE_PENDING',
        deleteAfter: now,
        lastError: 'REPORT_RECOVERY_DEADLINE',
      },
      now,
    });
  });
  return 'MISSING';
}

export async function recoverMissingReports(
  deps: ReportRecoveryDeps,
  limit = 20,
): Promise<{ readonly recovered: number; readonly missing: number }> {
  const now = deps.clock();
  const rows = await nativeResourcesInStatus(deps.db, {
    statuses: WAITING,
    before: now,
    limit: limit * 5,
  });
  let recovered = 0;
  let missing = 0;
  for (const resource of rows.filter((r) => isDue(r, deps, now)).slice(0, limit)) {
    const outcome = await recoverOne(deps, resource, now);
    if (outcome === 'RECOVERED') recovered += 1;
    if (outcome === 'MISSING') missing += 1;
  }
  return { recovered, missing };
}
