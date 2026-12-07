/**
 * E2-V2 — orçamento (sem rede).
 *   node tools/budget.mjs show
 *   node tools/budget.mjs record <tentativa> <twilioUSD> <millisUSD>
 * Valores por DIFERENÇA DE SALDO (Twilio: saldo antes/depois no run.json ou no
 * console; Millis: painel). Não são fatura.
 */
import { join } from 'node:path';
import { BUDGET, loadLedger, recordCost, saveLedger, spentUsd } from '../src/budget.mjs';
import { loadConfig } from '../src/config.mjs';

const config = loadConfig();
const file = join(config.runsDir, 'budget-ledger.json');
const [command, attemptId, twilioUsd, millisUsd] = process.argv.slice(2);
const ledger = loadLedger(file);

if (command === 'record') {
  const {
    ledger: next,
    entry,
    alerts,
  } = recordCost(ledger, {
    attemptId,
    twilioUsd,
    millisUsd,
    source: 'DIFERENÇA DE SALDO (operador)',
    at: new Date().toISOString(),
  });
  saveLedger(file, next);
  console.log(JSON.stringify({ entry, spentUsd: spentUsd(next), alerts }, null, 2));
  if (alerts.length > 0) console.log('ATENÇÃO: critério de interrupção atingido — pare e reporte.');
} else {
  console.log(
    JSON.stringify(
      {
        budget: BUDGET,
        spentUsd: spentUsd(ledger),
        pending: ledger.pending,
        entries: ledger.entries,
      },
      null,
      2,
    ),
  );
}
