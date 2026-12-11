import type { PostCallReport } from '@voice-agent/contracts';
import type { DatabaseInstance } from '../client/connection.js';
import { applyNativeCallStatus } from '../repositories/native-call-status.js';
import { NativeTelephonyMaintenance } from '../repositories/native-telephony-maintenance.js';
import { NativeTelephonyOriginator } from '../repositories/native-telephony-originator.js';
import { executeNativeTool } from '../repositories/native-tool-gateway.js';
import { receiveNativeReport } from '../repositories/report-inbox-intake.js';
import { DrizzleSchedulingAgentService } from '../repositories/scheduling-agent-service.js';
import {
  createAgentProviderSim,
  createPstnSim,
  NATIVE_TEST_CONFIG,
  rawTestReport,
  TEST_REPORT_CODEC,
} from './native-telephony-harness.js';
import { attemptOf, resourceOf } from './native-telephony-queries.js';
import { NATIVE_ESTIMATES, type NativeScenario } from './native-telephony-scenario.js';
import { createNativeRunner, prepareNativeAttempt } from './native-telephony-runner.js';

/**
 * B2-2/B2-3 — uma LIGAÇÃO nativa completa, simulada no nível das portas: a
 * originação real grava tudo e devolve as credenciais por tentativa (só os
 * simuladores as veem, como o fornecedor real); ferramentas, status e
 * relatório entram pelas mesmas funções que a borda HTTP chama.
 */
export const REPORT_GRACE_MS = 5 * 60_000;

export function createNativeStack(db: DatabaseInstance, clock: () => Date) {
  const agents = createAgentProviderSim();
  const pstn = createPstnSim();
  const originator = new NativeTelephonyOriginator({
    db,
    agents,
    pstn,
    config: NATIVE_TEST_CONFIG,
    clock,
  });
  const maintenance = new NativeTelephonyMaintenance({
    db,
    agents,
    pstn,
    codec: TEST_REPORT_CODEC,
    clock,
    config: {
      owner: 'maintenance-test',
      historyCheckIntervalMs: 60_000,
      orphanAfterMs: 600_000,
      staleCallAfterMs: 900_000,
      reportOverdueMinutes: 120,
    },
  });
  const scheduling = new DrizzleSchedulingAgentService(db, { clock });
  return {
    agents,
    pstn,
    originator,
    maintenance,
    scheduling,
    ...createNativeRunner(db, { originator, clock }),
  };
}

export type NativeStack = ReturnType<typeof createNativeStack>;

const tokenOf = (url: string) => new URL(url).searchParams.get('t')!;

interface CallContext {
  readonly db: DatabaseInstance;
  readonly stack: NativeStack;
  readonly clock: () => Date;
  readonly tokens: { readonly tool: string; readonly report: string; readonly status: string };
  readonly callRef: string;
  readonly agentRef: string;
  readonly sessionRef: string;
}

const FINISHED = ['completed', 'busy', 'failed', 'no-answer', 'canceled'];

interface StatusOptions {
  readonly answered?: boolean;
  readonly finished?: boolean;
  readonly token?: string;
  readonly callRef?: string;
}

function statusOf(ctx: CallContext) {
  return (status: string, options: StatusOptions = {}) =>
    applyNativeCallStatus(ctx.db, {
      token: options.token ?? ctx.tokens.status,
      callRef: options.callRef ?? ctx.callRef,
      status,
      finished: options.finished ?? FINISHED.includes(status),
      answered: options.answered ?? (status === 'in-progress' || status === 'completed'),
      rawBody: `CallStatus=${status}`,
      now: ctx.clock(),
      reportGraceMs: REPORT_GRACE_MS,
      provider: ctx.stack.pstn.providerName,
    });
}

interface ReportOptions {
  readonly sessionRef?: string;
  readonly agentRef?: string | null;
  readonly token?: string;
}

function reportOf(ctx: CallContext) {
  return (report: PostCallReport, options: ReportOptions = {}) =>
    receiveNativeReport(ctx.db, {
      token: options.token ?? ctx.tokens.report,
      rawBody: rawTestReport({
        sessionRef: options.sessionRef ?? ctx.sessionRef,
        agentRef: options.agentRef === undefined ? ctx.agentRef : options.agentRef,
        report,
      }),
      codec: TEST_REPORT_CODEC,
      now: ctx.clock(),
    });
}

function toolOf(ctx: CallContext) {
  return (toolName: string, args: Record<string, unknown> = {}, token = ctx.tokens.tool) =>
    executeNativeTool(
      { db: ctx.db, service: ctx.stack.scheduling },
      { token, toolName, arguments: args, now: ctx.clock() },
    );
}

export async function startLiveCall(
  db: DatabaseInstance,
  input: {
    readonly stack: NativeStack;
    readonly scenario: NativeScenario;
    readonly clock: () => Date;
  },
) {
  const { stack, scenario, clock } = input;
  const key = await prepareNativeAttempt(db, scenario, clock());
  await stack.guarded.originate(key, NATIVE_ESTIMATES);
  const spec = stack.agents.created.at(-1)!;
  const placed = stack.pstn.placed.at(-1)!;
  const ctx: CallContext = {
    db,
    stack,
    clock,
    tokens: {
      tool: spec.toolCredential,
      report: tokenOf(spec.reportEndpointUrl),
      status: tokenOf(placed.statusCallbackUrl),
    },
    callRef: (await attemptOf(db, key)).providerReference!,
    agentRef: (await resourceOf(db, key))!.agentRef!,
    sessionRef: `provider-session-${key.attemptId.slice(0, 8)}`,
  };
  return { key, scenario, ...ctx, tool: toolOf(ctx), status: statusOf(ctx), report: reportOf(ctx) };
}

export type LiveCall = Awaited<ReturnType<typeof startLiveCall>>;
