/**
 * E2-V2 — orçamento do Bloco 1 (operador, 07/12/2026): total US$ 5,00,
 * interrupção em US$ 4,00, teto estimado de US$ 1,50 por ligação.
 * Regras (falha fechada):
 * - nenhuma ligação começa com custo de ligação anterior ainda NÃO registrado;
 * - gasto ≥ US$ 4,00 ⇒ `STOPPED` (encerra o bloco);
 * - gasto + reserva do experimento > US$ 4,00 ⇒ `INSUFFICIENT_MARGIN`
 *   (a margem restante não cobre a pior hipótese da ligação);
 * - L5 (contingência) exige justificativa escrita;
 * - custo de uma ligação > teto por ligação ⇒ alerta de interrupção.
 * Custos vêm de diferença de saldo (Twilio pela API de saldo; Millis pelo
 * painel), como na E0 — não são fatura.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const BUDGET = Object.freeze({ totalUsd: 5, stopAtUsd: 4, perCallCapUsd: 1.5 });

/**
 * Taxas de PLANEJAMENTO (não fatura), com folga sobre o observado: E0 =
 * Twilio US$ 0,1414 por 64 s (cobrança por minuto arredondado ⇒ ~US$ 0,07/min)
 * e Millis US$ 0,0699 por 64 s; E2-V até US$ 0,30 por 96 s com voz premium.
 */
export const RATE_ASSUMPTIONS = Object.freeze({
  twilioPerMinuteUsd: 0.08,
  millisPerMinuteUsd: 0.12,
});

/** Pior caso pela duração máxima (TimeLimit) — deve caber na reserva do experimento. */
export function worstCaseUsd(exp) {
  const minutes = Math.ceil(exp.timeLimitSeconds / 60);
  const perMinute = RATE_ASSUMPTIONS.twilioPerMinuteUsd + RATE_ASSUMPTIONS.millisPerMinuteUsd;
  return Math.round(minutes * perMinute * 100) / 100;
}

const cents = (usd) => Math.round(Number(usd) * 100);

export function emptyLedger() {
  return { budget: BUDGET, entries: [], pending: [] };
}

export function loadLedger(file) {
  if (!existsSync(file)) return emptyLedger();
  return JSON.parse(readFileSync(file, 'utf8'));
}

export function saveLedger(file, ledger) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(ledger, null, 2)}\n`);
}

export const spentUsd = (ledger) =>
  ledger.entries.reduce((sum, entry) => sum + cents(entry.totalUsd), 0) / 100;

export function canStart(ledger, exp, { justification = '' } = {}) {
  const spent = spentUsd(ledger);
  const remainingToStop = (cents(BUDGET.stopAtUsd) - cents(spent)) / 100;
  const base = { spentUsd: spent, remainingToStopUsd: remainingToStop, reserveUsd: exp.reserveUsd };
  if (ledger.pending.length > 0) return { ...base, decision: 'COST_PENDING' };
  if (cents(spent) >= cents(BUDGET.stopAtUsd)) return { ...base, decision: 'STOPPED' };
  if (cents(spent) + cents(exp.reserveUsd) > cents(BUDGET.stopAtUsd)) {
    return { ...base, decision: 'INSUFFICIENT_MARGIN' };
  }
  if (exp.contingencyOnly && justification.trim().length < 20) {
    return { ...base, decision: 'CONTINGENCY_NOT_JUSTIFIED' };
  }
  return { ...base, decision: 'ALLOWED' };
}

/** Marca a tentativa como pendente de custo ANTES de discar. */
export function markPending(ledger, { experimentId, attemptId, at }) {
  return { ...ledger, pending: [...ledger.pending, { experimentId, attemptId, at }] };
}

/** Registra o custo observado (diferença de saldo) e libera a pendência. */
export function recordCost(ledger, { attemptId, twilioUsd, millisUsd, source, at }) {
  if (!ledger.pending.some((item) => item.attemptId === attemptId)) {
    throw new Error('tentativa sem pendência de custo');
  }
  for (const value of [twilioUsd, millisUsd]) {
    if (!Number.isFinite(Number(value)) || Number(value) < 0) throw new Error('custo inválido');
  }
  const totalUsd = (cents(twilioUsd) + cents(millisUsd)) / 100;
  const pending = ledger.pending.find((item) => item.attemptId === attemptId);
  const entry = {
    ...pending,
    twilioUsd: Number(twilioUsd),
    millisUsd: Number(millisUsd),
    totalUsd,
    source,
    recordedAt: at,
  };
  const next = {
    ...ledger,
    entries: [...ledger.entries, entry],
    pending: ledger.pending.filter((item) => item.attemptId !== attemptId),
  };
  const alerts = [];
  if (cents(totalUsd) > cents(BUDGET.perCallCapUsd)) alerts.push('PER_CALL_CAP_EXCEEDED');
  if (cents(spentUsd(next)) >= cents(BUDGET.stopAtUsd)) alerts.push('STOP_THRESHOLD_REACHED');
  return { ledger: next, entry, alerts };
}
