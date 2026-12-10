import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BUDGET,
  canStart,
  emptyLedger,
  markPending,
  recordCost,
  spentUsd,
  worstCaseUsd,
} from '../src/budget.mjs';
import { EXPERIMENTS } from '../src/experiments.mjs';
import { assertArmed, confirmationPhrase, maskPhone } from '../src/guard.mjs';

const at = '2026-12-08T13:00:00Z';

function spend(amounts) {
  let ledger = emptyLedger();
  amounts.forEach((usd, i) => {
    ledger = markPending(ledger, { experimentId: 'L1', attemptId: `t${i}`, at });
    ledger = recordCost(ledger, {
      attemptId: `t${i}`,
      twilioUsd: usd,
      millisUsd: 0,
      source: 'teste',
      at,
    }).ledger;
  });
  return ledger;
}

test('orçamento aprovado pelo operador: US$ 5, parada em US$ 4, teto US$ 1,50', () => {
  assert.deepEqual(BUDGET, { totalUsd: 5, stopAtUsd: 4, perCallCapUsd: 1.5 });
  assert.equal(EXPERIMENTS.L1.reserveUsd, 1.5);
  assert.equal(EXPERIMENTS.L4.reserveUsd, 0.5);
});

test('margem: não inicia se gasto + reserva ultrapassar US$ 4', () => {
  assert.equal(canStart(emptyLedger(), EXPERIMENTS.L1).decision, 'ALLOWED');
  assert.equal(canStart(spend([2.5]), EXPERIMENTS.L1).decision, 'ALLOWED');
  assert.equal(canStart(spend([2.51]), EXPERIMENTS.L1).decision, 'INSUFFICIENT_MARGIN');
  assert.equal(canStart(spend([3.4]), EXPERIMENTS.L4).decision, 'ALLOWED');
  assert.equal(canStart(spend([3.51]), EXPERIMENTS.L4).decision, 'INSUFFICIENT_MARGIN');
  assert.equal(canStart(spend([4]), EXPERIMENTS.L4).decision, 'STOPPED');
});

test('custo pendente bloqueia a próxima ligação', () => {
  const ledger = markPending(emptyLedger(), { experimentId: 'L1', attemptId: 'x', at });
  assert.equal(canStart(ledger, EXPERIMENTS.L2).decision, 'COST_PENDING');
});

test('contingência L5 exige justificativa escrita', () => {
  assert.equal(canStart(emptyLedger(), EXPERIMENTS.L5).decision, 'CONTINGENCY_NOT_JUSTIFIED');
  const justification = 'C1 inconclusiva: relatório não chegou na L1';
  assert.equal(canStart(emptyLedger(), EXPERIMENTS.L5, { justification }).decision, 'ALLOWED');
});

test('registro de custo: alertas de teto por ligação e de parada; valores inválidos', () => {
  let ledger = markPending(emptyLedger(), { experimentId: 'L1', attemptId: 'a', at });
  const over = recordCost(ledger, {
    attemptId: 'a',
    twilioUsd: 0.9,
    millisUsd: 0.61,
    source: 't',
    at,
  });
  assert.deepEqual(over.alerts, ['PER_CALL_CAP_EXCEEDED']);
  assert.equal(spentUsd(over.ledger), 1.51);
  ledger = markPending(emptyLedger(), { experimentId: 'L1', attemptId: 'b', at });
  assert.throws(() =>
    recordCost(ledger, { attemptId: 'b', twilioUsd: -1, millisUsd: 0, source: 't', at }),
  );
  assert.throws(() =>
    recordCost(ledger, { attemptId: 'zz', twilioUsd: 1, millisUsd: 0, source: 't', at }),
  );
  assert.deepEqual(spend([1.5, 1.5, 1]).entries.length, 3);
  assert.equal(canStart(spend([1.5, 1.5, 1]), EXPERIMENTS.L4).decision, 'STOPPED');
});

test('portão: todas as condições juntas', () => {
  const env = { E2V2_ARMED: 'SIM', E2V2_OPERATOR_PHONE: '+5511999990000' };
  const ok = {
    env,
    typedPhrase: confirmationPhrase('L1'),
    experimentId: 'L1',
    destination: '+5511999990000',
    budgetDecision: 'ALLOWED',
  };
  assert.equal(assertArmed(ok).kind, 'ARMED');
  assert.equal(assertArmed(ok).destination, maskPhone('+5511999990000'));
  for (const bad of [
    { env: { ...env, E2V2_ARMED: 'sim' } },
    { typedPhrase: 'AUTORIZO L2 E2V2' },
    { destination: '+5511999990001' },
    { budgetDecision: 'INSUFFICIENT_MARGIN' },
    { env: { ...env, E2V2_OPERATOR_PHONE: '11999990000' }, destination: '11999990000' },
  ]) {
    assert.equal(assertArmed({ ...ok, ...bad }).kind, 'REFUSED');
  }
  assert.equal(maskPhone('+5511999990000').includes('99999'), false);
});

test('pior caso pela duração máxima cabe na reserva de cada ligação (L1 com 6 min)', () => {
  assert.equal(EXPERIMENTS.L1.timeLimitSeconds, 360);
  assert.equal(worstCaseUsd(EXPERIMENTS.L1), 1.2);
  for (const exp of Object.values(EXPERIMENTS)) {
    assert.ok(
      worstCaseUsd(exp) <= exp.reserveUsd,
      `${exp.id}: ${worstCaseUsd(exp)} > ${exp.reserveUsd}`,
    );
    assert.ok(exp.reserveUsd <= BUDGET.perCallCapUsd, exp.id);
  }
  const planned = ['L1', 'L2', 'L3', 'L4'].reduce(
    (sum, id) => sum + worstCaseUsd(EXPERIMENTS[id]),
    0,
  );
  assert.ok(planned <= BUDGET.stopAtUsd, `L1–L4 no pior caso: ${planned}`);
});
