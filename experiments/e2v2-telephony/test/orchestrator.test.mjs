import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { emptyLedger, loadLedger, markPending, saveLedger } from '../src/budget.mjs';
import { EXPERIMENTS } from '../src/experiments.mjs';
import { confirmationPhrase } from '../src/guard.mjs';
import { runExperiment } from '../src/orchestrator.mjs';

const PHONE = '+5511999990000';

function harness({
  exp = EXPERIMENTS.L1,
  agentStatuses = [200],
  dialError = null,
  deliveries = 1,
} = {}) {
  const order = [];
  const dir = mkdtempSync(join(tmpdir(), 'e2v2-run-'));
  let clock = 0;
  const attempts = {};
  const deps = {
    config: {
      operatorPhone: PHONE,
      publicBaseUrl: 'https://tunel.example.com/',
      twilio: { from: '+15550000000' },
      millis: {
        wsBase: 'wss://api-west.millis.ai:8080',
        publicKey: 'pk',
        voice: { provider: 'elevenlabs', voice_id: 'v' },
        llmModel: null,
      },
    },
    env: { E2V2_ARMED: 'SIM', E2V2_OPERATOR_PHONE: PHONE },
    typedPhrase: confirmationPhrase(exp.id),
    ledgerFile: join(dir, 'ledger.json'),
    clock: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
    pollMs: 5_000,
    lab: {
      register: async (body) => {
        order.push('lab.register');
        attempts[body.attemptId] = body;
      },
      patch: async (_id, body) => order.push(`lab.patch:${Object.keys(body)}`),
      revoke: async () => order.push('lab.revoke'),
      get: async () => ({ evidence: { reports: Array.from({ length: deliveries }) } }),
    },
    millis: {
      createAgent: async (_armed, body) => {
        order.push(`millis.create:${body.config.flow.response_delay?.generic_delay ?? 'base'}`);
        const status = agentStatuses.shift();
        return {
          status,
          agentId: status === 200 ? 'agente-1' : null,
          validationError: status === 422 ? ['body.config.flow'] : null,
        };
      },
      deleteAgent: async () => {
        order.push('millis.delete');
        return { status: 200, success: true };
      },
      listCallLogsByAgent: async () => ({ status: 200, json: { histories: [] } }),
      getCallLog: async () => ({ status: 404, json: null }),
    },
    twilio: {
      fetchBalance: async () => ({ balance: '10.00', currency: 'USD' }),
      createCall: async (armed, input) => {
        order.push(`twilio.call:${armed.kind}`);
        assert.equal(
          loadLedger(deps.ledgerFile).pending.length,
          1,
          'custo pendente gravado antes de discar',
        );
        assert.equal(input.to, PHONE);
        assert.match(input.twiml, /<Parameter name="vap_attempt"/);
        if (dialError) throw dialError;
        return { callSid: `CA${'1'.repeat(32)}`, status: 'queued' };
      },
      fetchCall: async () => ({
        status: 'completed',
        duration: '70',
        price: '-0.14',
        price_unit: 'USD',
      }),
    },
    writeRun: (_id, run) => order.push(`write:${run.agentDeletion?.success}`),
  };
  return { deps, order, attempts, exp };
}

test('caminho completo: ordem das etapas e limpeza', async () => {
  const { deps, order, exp } = harness();
  const result = await runExperiment(deps, exp);
  assert.equal(result.status, 'COMPLETED');
  assert.deepEqual(order, [
    'lab.register',
    'millis.create:base',
    'lab.patch:agentId',
    'twilio.call:ARMED',
    'lab.patch:callSid',
    'millis.delete',
    'lab.revoke',
    'write:true',
  ]);
  assert.equal(result.run.call.status, 'completed');
  assert.equal(result.run.reports.deliveries, 1);
  assert.equal(
    loadLedger(deps.ledgerFile).pending.length,
    1,
    'custo continua pendente até o registro',
  );
});

test('orçamento ou portão recusados: nada é criado nem discado', async () => {
  const pending = harness();
  saveLedger(
    pending.deps.ledgerFile,
    markPending(emptyLedger(), { experimentId: 'L1', attemptId: 'x', at: 'a' }),
  );
  assert.equal((await runExperiment(pending.deps, pending.exp)).budget.decision, 'COST_PENDING');
  const unarmed = harness();
  unarmed.deps.typedPhrase = 'autorizo';
  const refused = await runExperiment(unarmed.deps, unarmed.exp);
  assert.equal(refused.stage, 'GUARD');
  assert.deepEqual([...pending.order, ...unarmed.order], []);
});

test('422 com perfil de naturalidade: segunda criação sem o perfil', async () => {
  const { deps, order } = harness({ exp: EXPERIMENTS.L2, agentStatuses: [422, 200] });
  const result = await runExperiment(deps, EXPERIMENTS.L2);
  assert.equal(result.status, 'COMPLETED');
  assert.deepEqual(order.slice(1, 3), ['millis.create:700', 'millis.create:base']);
  assert.equal(result.run.agentCreation.length, 2);
});

test('agente não criado: sem ligação e sem custo pendente', async () => {
  const { deps, order, exp } = harness({ agentStatuses: [500] });
  assert.equal((await runExperiment(deps, exp)).status, 'AGENT_NOT_CREATED');
  assert.equal(
    order.some((step) => step.startsWith('twilio')),
    false,
  );
  assert.equal(loadLedger(deps.ledgerFile).pending.length, 0);
  assert.ok(order.includes('lab.revoke'));
});

test('falha ao discar: agente excluído, credenciais revogadas, custo segue pendente', async () => {
  const { deps, order, exp } = harness({ dialError: new Error('HTTP 400') });
  await assert.rejects(runExperiment(deps, exp), /HTTP 400/);
  assert.deepEqual(order.slice(-3), ['millis.delete', 'lab.revoke', 'write:true']);
  assert.equal(loadLedger(deps.ledgerFile).pending.length, 1);
});

test('sem relatório: consulta de reserva pelo histórico da Millis', async () => {
  const { deps, exp } = harness({ deliveries: 0 });
  const result = await runExperiment(deps, exp);
  assert.deepEqual(result.run.backup, { status: 200, histories: 0, sessionId: null });
  assert.equal(result.run.reports.deliveries, 0);
});
