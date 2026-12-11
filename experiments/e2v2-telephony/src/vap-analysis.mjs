/**
 * E2-V2 — combinação da inspeção estrutural com o adaptador e a avaliação da
 * VAP (injetados; o carregamento do código TypeScript é feito pelo chamador).
 *
 * Invariantes verificados em cada relatório:
 * - `depthRule`: estrutura não inspecionada por profundidade ⇒ histórico
 *   INCOMPLETO (requisito da E4). A VAP aplica desde a B2-1
 *   (`STRUCTURE_UNINSPECTED`); `depthRule.vapMatchesRequirement` confere.
 * - `optOutPreserved`: opt-out explícito comprovado (ferramenta registrada
 *   no laboratório OU fala inteira classificada como pedido pela VAP) é
 *   mantido mesmo com histórico incompleto (integridade nunca o anula).
 */
import { TOOL_NAMES } from './agent-spec.mjs';
import { inspectReport } from './report-inspect.mjs';

function intentOf(summary) {
  const intent = summary?.attempt?.intent;
  if (!intent?.startsAt) return null;
  return {
    listRevision: intent.listRevision,
    option: intent.option,
    startsAt: intent.startsAt,
    timeZone: 'America/Sao_Paulo',
  };
}

export function analyzeWithVap({ raw, summary, integrations, contracts, receivedAt }) {
  const inspection = inspectReport(raw);
  const adapted = integrations.adaptMillisSessionReport(
    { provider: 'millis', headers: {}, rawBody: raw, receivedAt },
    { toolNames: new Map(Object.entries(TOOL_NAMES)) },
  );
  if (!adapted)
    return {
      inspection,
      vap: { adapted: false, note: 'quarentena (sem session_id ou corpo inválido)' },
    };
  const report = adapted.event.report;
  const evaluation = contracts.evaluatePostCallReport(report, intentOf(summary));
  const toolOptOut = Boolean(summary?.attempt?.optOut);
  const conservative = inspection.uninspectedPaths.length > 0 ? 'INCOMPLETE' : report.integrity;
  return {
    inspection,
    vap: {
      adapted: true,
      integrity: report.integrity,
      ordering: report.ordering,
      issues: adapted.issues,
      functionCallDivergences: adapted.functionCallDivergences ?? [],
      endStatusEvidence: adapted.endStatusEvidence ?? null,
      endReason: report.endReason,
      durationSeconds: report.durationSeconds,
      entries: countKinds(report.entries),
      evaluation: {
        interlocution: evaluation.interlocution,
        complete: evaluation.complete,
        optOut: evaluation.optOut,
        booking: evaluation.booking,
      },
    },
    depthRule: {
      uninspectedPaths: inspection.uninspectedPaths.length,
      conservativeIntegrity: conservative,
      vapMatchesRequirement: conservative === report.integrity,
    },
    optOutPreserved: {
      toolRecorded: toolOptOut,
      vapEvidence: evaluation.optOut,
      preserved: toolOptOut || evaluation.optOut === 'REQUESTED',
      despiteIncomplete:
        conservative === 'INCOMPLETE' && (toolOptOut || evaluation.optOut === 'REQUESTED'),
    },
  };
}

function countKinds(entries) {
  const counts = {};
  for (const entry of entries) {
    const key = entry.kind === 'TOOL_CALL' ? `TOOL_CALL:${entry.toolName}` : entry.kind;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}
