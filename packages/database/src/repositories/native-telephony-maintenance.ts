import type {
  ConversationAgentProviderPort,
  PstnCallProviderPort,
  SessionReportCodec,
} from '@voice-agent/contracts';
import type { DatabaseInstance } from '../client/connection.js';
import {
  deletePendingAgents,
  settleStaleCalls,
  sweepOrphanAgents,
} from './native-agent-cleanup.js';
import { recoverMissingReports } from './native-report-recovery.js';
import { DrizzlePostCallReconciliationService } from './post-call-reconciliation-service.js';
import { NativeReportProcessor } from './report-inbox-processor.js';
import { purgeExpiredReportBodies } from './report-retention.js';

/**
 * B2-2/B2-3 — rodada de manutenção (o agendador da composição a chama em
 * intervalo fixo; várias instâncias podem rodar: leases e condições
 * idempotentes). Ordem: processar relatórios → recuperar ausentes → assentar
 * chamadas sem status → órfãos → excluir agentes liberados → prazo de
 * relatório (`expireOverdue`) → retenção. Uma etapa que falha não impede as
 * demais e fica registrada no resumo (sem conteúdo).
 */
export interface NativeMaintenanceConfig {
  readonly owner: string;
  readonly historyCheckIntervalMs: number;
  readonly orphanAfterMs: number;
  readonly staleCallAfterMs: number;
  /** Relatório ausente além deste prazo (minutos) ⇒ revisão (destino continua bloqueado). */
  readonly reportOverdueMinutes: number;
}

export interface NativeMaintenanceDeps {
  readonly db: DatabaseInstance;
  readonly agents: ConversationAgentProviderPort;
  readonly pstn: PstnCallProviderPort;
  readonly codec: SessionReportCodec;
  readonly clock: () => Date;
  readonly config: NativeMaintenanceConfig;
}

export type MaintenanceSummary = Readonly<Record<string, number | 'ERROR'>>;

export class NativeTelephonyMaintenance {
  private readonly processor: NativeReportProcessor;
  private readonly reconciliations: DrizzlePostCallReconciliationService;

  constructor(private readonly deps: NativeMaintenanceDeps) {
    this.reconciliations = new DrizzlePostCallReconciliationService(deps.db, { clock: deps.clock });
    this.processor = new NativeReportProcessor({
      db: deps.db,
      codec: deps.codec,
      reconciliations: this.reconciliations,
      owner: deps.config.owner,
      clock: deps.clock,
    });
  }

  async runOnce(): Promise<MaintenanceSummary> {
    const { deps } = this;
    const cleanup = { ...deps, ...deps.config };
    const steps: ReadonlyArray<readonly [string, () => Promise<number>]> = [
      ['reportsProcessed', () => this.processor.runOnce()],
      ['reportsRecovered', async () => (await this.recover()).recovered],
      ['staleCallsSettled', () => settleStaleCalls(cleanup)],
      ['orphansSwept', () => sweepOrphanAgents(cleanup)],
      ['agentsDeleted', () => deletePendingAgents(cleanup)],
      ['reportsProcessedAfterRecovery', () => this.processor.runOnce()],
      [
        'overdueToReview',
        () =>
          this.reconciliations.expireOverdue({
            olderThanMinutes: deps.config.reportOverdueMinutes,
          }),
      ],
      ['reportBodiesPurged', () => purgeExpiredReportBodies(deps.db, { now: deps.clock() })],
    ];
    const summary: Record<string, number | 'ERROR'> = {};
    for (const [name, step] of steps) {
      summary[name] = await step().catch(() => 'ERROR' as const);
    }
    return summary;
  }

  private recover() {
    const { deps } = this;
    return recoverMissingReports({
      db: deps.db,
      agents: deps.agents,
      codec: deps.codec,
      clock: deps.clock,
      checkIntervalMs: deps.config.historyCheckIntervalMs,
    });
  }
}
