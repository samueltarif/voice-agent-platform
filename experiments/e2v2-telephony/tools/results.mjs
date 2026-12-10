/**
 * E2-V2 — consolida a evidência REDIGIDA de `runs/` num rascunho da matriz
 * C1–C10 (a classificação final REAL/DOC/HIPÓTESE/LACUNA é revisada à mão).
 * Uso: node tools/results.mjs [runs]   → imprime JSON (sem falas nem segredos)
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] ?? 'runs';
const read = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);

function attemptRow(id) {
  const summary = read(join(dir, id, 'summary.json'));
  const run = read(join(dir, id, 'run.json'));
  if (!summary) return null;
  const ev = summary.evidence;
  const reports = ev.reports ?? [];
  return {
    attempt: id,
    experiment: summary.attempt.experimentId,
    twilio: run?.call ?? null,
    agentCreation: run?.agentCreation ?? null,
    agentDeleted: run?.agentDeletion?.success ?? null,
    C1_reportDeliveries: reports.length,
    C1_backup: run?.backup ?? null,
    C2_replies: reports.map((r) => `${r.reply}${r.duplicate ? ' (dup)' : ''}`),
    C2_deliveryTimes: reports.map((r) => r.at),
    C3_callStatus: reports.map((r) => r.inspection?.callStatus),
    C4_correlation: reports.map((r) => ({
      outcome: r.correlation?.outcome,
      via: r.correlation?.via,
    })),
    C4_metadataKeys: reports[0]?.inspection?.metadataKeys ?? null,
    C4_carrierCallLog: reports[0]?.inspection?.carrierCallLog ?? null,
    C4_extraPromptKeys: (ev.extraPrompts ?? []).map((e) => e.keys),
    C6_toolCalls: (ev.toolCalls ?? []).map((t) => t.tool),
    C6_toolMetadataKeys: [...new Set((ev.toolCalls ?? []).flatMap((t) => t.metadataKeys ?? []))],
    C6_rejectedToolCalls: (ev.rejectedToolCalls ?? []).map((t) => t.outcome),
    C7_reportAuth: reports.map((r) => ({ query: r.queryAuth, header: r.headerAuth })),
    C8_depth: reports.map((r) => ({
      max: r.inspection?.maxDepth,
      uninspected: r.inspection?.uninspectedPaths?.length,
      textual: r.inspection?.textualPaths?.length,
      unknownKeys: r.inspection?.unknownTopLevelKeys,
    })),
    C9_twilioEvents: (ev.twilioEvents ?? []).map((e) => `${e.CallStatus}:${e.sigCheck}`),
    C11_leadData: summary.attempt.leadData
      ? {
          submissions: summary.attempt.leadData.submissions,
          fieldsAccepted: Object.keys(summary.attempt.leadData.masked ?? {}),
          missing: summary.attempt.leadData.missing,
          lastInvalid: summary.attempt.leadData.lastInvalid,
          products: summary.attempt.leadData.masked?.productsOfInterest?.categories ?? null,
        }
      : null,
    optOutTool: Boolean(summary.attempt.optOut),
    intent: summary.attempt.intent ? { option: summary.attempt.intent.option } : null,
  };
}

const ids = existsSync(dir) ? readdirSync(dir).filter((name) => /^[0-9a-f-]{36}$/.test(name)) : [];
const ledger = read(join(dir, 'budget-ledger.json'));
console.log(
  JSON.stringify(
    {
      attempts: ids.map(attemptRow).filter(Boolean),
      budget: ledger ? { entries: ledger.entries, pending: ledger.pending } : null,
    },
    null,
    2,
  ),
);
