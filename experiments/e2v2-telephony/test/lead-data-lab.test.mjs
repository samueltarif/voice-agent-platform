import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { TOOL_CREDENTIAL_HEADER, issueAttemptSecrets } from '../src/credentials.mjs';
import { EXPERIMENTS } from '../src/experiments.mjs';
import { createControlServer } from '../webhook/control.mjs';
import { createLabServer } from '../webhook/lab-server.mjs';
import { createLabState } from '../webhook/lab-state.mjs';

const runsDir = mkdtempSync(join(tmpdir(), 'e2v2-lead-'));
const ID = '1ead0000-0000-4000-8000-000000000001';
const listen = (server) =>
  new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
let pub;
let ctl;
let lab;
let plain;

const tool = (name, body, credential = plain.tool) =>
  fetch(`http://127.0.0.1:${pub.address().port}/tool/${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', [TOOL_CREDENTIAL_HEADER]: credential },
    body: JSON.stringify({ ...body, session_id: 'sessao-qualitec' }),
  });

before(async () => {
  lab = createLabState({ runsDir, logFile: join(runsDir, 'lab.jsonl') });
  pub = await listen(createLabServer(lab));
  ctl = await listen(createControlServer(lab));
  const issued = issueAttemptSecrets({ ttlSeconds: 900 });
  plain = issued.plain;
  const exp = EXPERIMENTS.L1;
  await fetch(`http://127.0.0.1:${ctl.address().port}/attempts`, {
    method: 'POST',
    body: JSON.stringify({
      attemptId: ID,
      experimentId: exp.id,
      ...issued.registration,
      toolScenario: exp.toolScenario,
      reportReplies: exp.reportReplies,
      redact: Object.values(plain),
    }),
  });
});
after(() => {
  pub.close();
  ctl.close();
});

test('sem credencial da tentativa, os dados não são aceitos nem gravados', async () => {
  assert.equal(
    (await tool('vap_record_lead_data', { name: 'Roberto Lima' }, 'x'.repeat(43))).status,
    401,
  );
  assert.equal(lab.registry.attempts.get(ID).leadData, null);
});

test('envio parcial com e-mail inválido ⇒ NEEDS_CONFIRMATION com inválidos e faltantes', async () => {
  const response = await (
    await tool('vap_record_lead_data', {
      name: 'Roberto Lima',
      company: 'Gases Sul Indústria Ltda',
      role: 'Gerente de Manutenção',
      email: 'roberto arroba gasessul',
    })
  ).json();
  assert.equal(response.result, 'NEEDS_CONFIRMATION');
  assert.deepEqual(response.invalid, [{ field: 'email', reason: 'INVALID_FORMAT' }]);
  assert.deepEqual(response.missing, ['phone', 'email', 'productsOfInterest', 'need']);
  assert.deepEqual(response.accepted, ['company', 'name', 'role']);
});

test('complemento ⇒ RECORDED; arquivo local completo; evidência só mascarada', async () => {
  const response = await (
    await tool('vap_record_lead_data', {
      phone: '(11) 95555-0123',
      email: 'roberto.lima@gasessul.exemplo.com.br',
      productsOfInterest: 'manômetros, válvulas criogênicas, calibração',
      need: 'Trocar manômetros da linha de oxigênio',
    })
  ).json();
  assert.equal(response.result, 'RECORDED');
  assert.deepEqual(response.missing, []);
  const raw = JSON.parse(readFileSync(join(runsDir, ID, 'raw', 'lead-data.json'), 'utf8'));
  assert.equal(raw.email, 'roberto.lima@gasessul.exemplo.com.br');
  assert.equal(raw.phone, '+5511955550123');
  const summary = readFileSync(join(runsDir, ID, 'summary.json'), 'utf8');
  for (const value of [
    'Roberto',
    'Gases Sul',
    'Gerente',
    '955550123',
    'roberto.lima',
    'oxigênio',
    'arroba',
  ]) {
    assert.equal(summary.includes(value), false, `evidência contém "${value}"`);
  }
  const parsed = JSON.parse(summary);
  assert.equal(parsed.attempt.leadData.submissions, 2);
  assert.deepEqual(parsed.attempt.leadData.missing, []);
  assert.deepEqual(
    parsed.evidence.toolCalls.map((call) => call.args.fields.length),
    [4, 4],
  );
});

test('a coleta não interfere no agendamento: oferta e pedido pendente continuam iguais', async () => {
  const offer = await (await tool('vap_find_slots', {})).json();
  assert.equal(offer.status, 'OFFERED');
  const booked = await (
    await tool('vap_request_booking', { listRevision: 1, option: 1, leadConfirmation: 'Sim.' })
  ).json();
  assert.equal(booked.status, 'PENDING_CONFIRMATION');
});
