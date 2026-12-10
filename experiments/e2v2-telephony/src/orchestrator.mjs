/**
 * E2-V2 — execução de UMA tentativa supervisionada. Ordem (falha fechada):
 * orçamento → portão armado → credenciais e registro no laboratório →
 * agente temporário (criação; 422 com perfil de naturalidade ⇒ 1 nova
 * tentativa sem o perfil) → custo PENDENTE gravado → ligação → status final →
 * espera do relatório (reserva: `GET /call-logs`) → exclusão do agente →
 * revogação das credenciais. Qualquer falha depois da criação do agente
 * ainda exclui o agente e revoga as credenciais (`finally`).
 * O custo final é registrado pelo operador (`tools/budget.mjs record`).
 */
import { randomUUID } from 'node:crypto';
import { buildAgentCreateBody } from './agent-spec.mjs';
import { canStart, loadLedger, markPending, saveLedger } from './budget.mjs';
import { issueAttemptSecrets } from './credentials.mjs';
import { assertArmed } from './guard.mjs';
import { buildStreamTwiml, millisStreamUrl } from './twiml.mjs';
import { awaitCallEnd, awaitReports, fetchReportBackup } from './orchestrator-wait.mjs';

async function createAgent(deps, armed, exp, ctx, run) {
  let created = await deps.millis.createAgent(armed, buildAgentCreateBody(exp, ctx));
  run.agentCreation = [
    { naturalness: exp.naturalness, status: created.status, rejected: created.validationError },
  ];
  if (!created.agentId && created.status === 422 && exp.naturalness !== 'BASE') {
    created = await deps.millis.createAgent(
      armed,
      buildAgentCreateBody(exp, ctx, { naturalness: false }),
    );
    run.agentCreation.push({
      naturalness: 'BASE (fallback)',
      status: created.status,
      rejected: created.validationError,
    });
  }
  return created.agentId;
}

async function dial(deps, armed, exp, ctx, agentId) {
  const { config } = deps;
  const twiml = buildStreamTwiml({
    streamUrl: millisStreamUrl({
      millisWsBase: config.millis.wsBase,
      publicKey: config.millis.publicKey,
      agentId,
    }),
    parameters: { vap_attempt: ctx.attemptId, vap_experiment: exp.id },
  });
  const statusCallback = new URL('/twilio/status', config.publicBaseUrl);
  statusCallback.searchParams.set('t', ctx.secrets.status);
  return deps.twilio.createCall(armed, {
    to: config.operatorPhone,
    from: config.twilio.from,
    twiml,
    statusCallback: statusCallback.toString(),
    ringTimeout: exp.ringTimeoutSeconds,
    timeLimit: exp.timeLimitSeconds,
  });
}

function gate(deps, exp, ledger) {
  const budget = canStart(ledger, exp, { justification: deps.justification ?? '' });
  if (budget.decision !== 'ALLOWED') return { refused: { stage: 'BUDGET', budget } };
  const armed = assertArmed({
    env: deps.env,
    typedPhrase: deps.typedPhrase,
    experimentId: exp.id,
    destination: deps.config.operatorPhone,
    budgetDecision: budget.decision,
  });
  if (armed.kind !== 'ARMED') return { refused: { stage: 'GUARD', problems: armed.problems } };
  return { armed, budget };
}

export async function runExperiment(deps, exp) {
  const now = deps.clock ?? (() => Date.now());
  const ledger = loadLedger(deps.ledgerFile);
  const gated = gate(deps, exp, ledger);
  if (gated.refused) return { status: 'REFUSED', ...gated.refused };
  const { armed } = gated;
  const attemptId = randomUUID();
  const secrets = issueAttemptSecrets({ ttlSeconds: exp.timeLimitSeconds + 900, now: now() });
  await deps.lab.register({
    attemptId,
    experimentId: exp.id,
    ...secrets.registration,
    toolScenario: exp.toolScenario,
    reportReplies: exp.reportReplies,
    redact: Object.values(secrets.plain),
  });
  const ctx = {
    attemptId,
    baseUrl: deps.config.publicBaseUrl,
    secrets: secrets.plain,
    voice: deps.config.millis.voice,
    llmModel: deps.config.millis.llmModel,
  };
  const run = {
    attemptId,
    experimentId: exp.id,
    startedAt: new Date(now()).toISOString(),
    budget: gated.budget,
  };
  let agentId = null;
  try {
    run.twilioBalanceBefore = await deps.twilio.fetchBalance().catch(() => null);
    agentId = await createAgent(deps, armed, exp, ctx, run);
    if (!agentId) return { status: 'AGENT_NOT_CREATED', run };
    await deps.lab.patch(attemptId, { agentId });
    saveLedger(
      deps.ledgerFile,
      markPending(ledger, { experimentId: exp.id, attemptId, at: run.startedAt }),
    );
    const call = await dial(deps, armed, exp, ctx, agentId);
    run.callSid = call.callSid;
    await deps.lab.patch(attemptId, { callSid: call.callSid });
    run.call = await awaitCallEnd(deps, exp, call.callSid);
    run.reports = await awaitReports(deps, exp, attemptId, run.call);
    if (run.reports.deliveries === 0)
      run.backup = await fetchReportBackup(deps, attemptId, agentId);
    run.twilioBalanceAfter = await deps.twilio.fetchBalance().catch(() => null);
    return { status: 'COMPLETED', run };
  } finally {
    if (agentId)
      run.agentDeletion = await deps.millis
        .deleteAgent(armed, agentId)
        .catch(() => ({ success: false }));
    await deps.lab.revoke(attemptId).catch(() => null);
    run.finishedAt = new Date(now()).toISOString();
    deps.writeRun?.(attemptId, run);
  }
}
