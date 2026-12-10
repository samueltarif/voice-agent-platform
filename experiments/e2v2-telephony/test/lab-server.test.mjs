import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import {
  REPORT_CREDENTIAL_HEADER,
  TOOL_CREDENTIAL_HEADER,
  issueAttemptSecrets,
} from '../src/credentials.mjs';
import { EXPERIMENTS } from '../src/experiments.mjs';
import { twilioSignature } from '../src/twilio-client.mjs';
import { createControlServer } from '../webhook/control.mjs';
import { createLabServer } from '../webhook/lab-server.mjs';
import { createLabState } from '../webhook/lab-state.mjs';

const AUTH = 'twilio-auth-token-de-teste-123456';
const PUBLIC = 'https://tunel.example.com/';
const runsDir = mkdtempSync(join(tmpdir(), 'e2v2-lab-'));
let pub;
let ctl;
let lab;

const listen = (server) =>
  new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
const url = (server, path) => `http://127.0.0.1:${server.address().port}${path}`;
const post = (path, body, headers = {}) =>
  fetch(url(pub, path), {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

async function register(attemptId, exp) {
  const { plain, registration } = issueAttemptSecrets({ ttlSeconds: 600 });
  const response = await fetch(url(ctl, '/attempts'), {
    method: 'POST',
    body: JSON.stringify({
      attemptId,
      experimentId: exp.id,
      ...registration,
      toolScenario: exp.toolScenario,
      reportReplies: exp.reportReplies,
      redact: Object.values(plain),
    }),
  });
  assert.equal(response.status, 201);
  return plain;
}

const A = '0a0a0a0a-0000-4000-8000-00000000000a';
const B = '0b0b0b0b-0000-4000-8000-00000000000b';
let a;
let b;

before(async () => {
  lab = createLabState({
    runsDir,
    staticSecrets: [AUTH],
    publicBaseUrl: PUBLIC,
    twilioAuthToken: AUTH,
    slowReplyMs: 50,
    logFile: join(runsDir, 'lab.jsonl'),
  });
  pub = await listen(createLabServer(lab));
  ctl = await listen(createControlServer(lab));
  a = await register(A, EXPERIMENTS.L2);
  b = await register(B, EXPERIMENTS.L3);
});
after(() => {
  pub.close();
  ctl.close();
});

test('ferramenta: sem credencial ou com credencial inválida ⇒ 401, nada executado', async () => {
  assert.equal((await post('/tool/vap_find_slots', { session_id: 's' })).status, 401);
  const wrong = await post(
    '/tool/vap_find_slots',
    { session_id: 's' },
    { [TOOL_CREDENTIAL_HEADER]: a.report },
  );
  assert.equal(wrong.status, 401);
  assert.equal(lab.registry.attempts.get(A).counters.findSlots, 0);
});

test('ferramenta: nomes herdados do protótipo nunca resolvem manipulador (regressão)', async () => {
  for (const name of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
    const response = await post(
      `/tool/${name}`,
      { session_id: 'sA' },
      { [TOOL_CREDENTIAL_HEADER]: a.tool },
    );
    assert.equal(response.status, 404, name);
    assert.equal(JSON.stringify(await response.json()).includes('Hash'), false);
  }
});

test('ferramenta: oferta no formato da VAP; L3 começa com falha técnica', async () => {
  const offer = await (
    await post('/tool/vap_find_slots', { session_id: 'sA' }, { [TOOL_CREDENTIAL_HEADER]: a.tool })
  ).json();
  assert.equal(offer.status, 'OFFERED');
  assert.match(
    offer.options[0].confirmationQuestion,
    /^Só para confirmar: .+\. Posso marcar a reunião nesse horário\?$/,
  );
  const fail = await (
    await post('/tool/vap_find_slots', { session_id: 'sB' }, { [TOOL_CREDENTIAL_HEADER]: b.tool })
  ).json();
  assert.equal(fail.result, 'TECHNICAL_ERROR');
  const retry = await (
    await post('/tool/vap_find_slots', { session_id: 'sB' }, { [TOOL_CREDENTIAL_HEADER]: b.tool })
  ).json();
  assert.equal(retry.status, 'OFFERED');
});

test('cruzamento entre sessões ⇒ 403; pedido válido fica pendente; opt-out preventivo', async () => {
  assert.equal(
    (await post('/tool/vap_find_slots', { session_id: 'sB' }, { [TOOL_CREDENTIAL_HEADER]: a.tool }))
      .status,
    403,
  );
  const booked = await (
    await post(
      '/tool/vap_request_booking',
      { session_id: 'sA', listRevision: '1', option: 2, leadConfirmation: 'Pode ser' },
      { [TOOL_CREDENTIAL_HEADER]: a.tool },
    )
  ).json();
  assert.equal(booked.status, 'PENDING_CONFIRMATION');
  assert.equal(lab.registry.attempts.get(A).intent.option, 2);
  const opt = await (
    await post(
      '/tool/vap_record_opt_out',
      { session_id: 'sA', leadPhrase: 'Não me ligue mais' },
      { [TOOL_CREDENTIAL_HEADER]: a.tool },
    )
  ).json();
  assert.equal(opt.status, 'RECORDED');
  assert.equal(lab.registry.attempts.get(A).intent, null);
  const after = await (
    await post(
      '/tool/vap_request_booking',
      { session_id: 'sA', listRevision: 1, option: 1, leadConfirmation: 'Sim' },
      { [TOOL_CREDENTIAL_HEADER]: a.tool },
    )
  ).json();
  assert.equal(after.reason, 'OPT_OUT_REQUESTED');
});

test('relatório: sem token ⇒ 401 e corpo não gravado; L2 responde 500 e aceita a reentrega', async () => {
  assert.equal((await post('/session/report', { session_id: 'sA', chat: [] })).status, 401);
  const report = {
    session_id: 'sA',
    agent_id: null,
    chat: [{ role: 'user', content: 'Oi' }],
    call_status: 'agent-ended',
  };
  const first = await post(`/session/report?t=${a.report}`, report);
  assert.equal(first.status, 500);
  const second = await post('/session/report', report, { [REPORT_CREDENTIAL_HEADER]: a.report });
  assert.equal(second.status, 200);
  const deliveries = lab.evidenceOf(A).reports;
  assert.deepEqual(
    deliveries.map((d) => [d.queryAuth, d.headerAuth, d.reply, d.duplicate]),
    [
      ['VALID', 'ABSENT', 'FAIL_500', false],
      ['ABSENT', 'VALID', 'OK', true],
    ],
  );
  assert.equal(deliveries[0].correlation.outcome, 'MATCHED');
  assert.deepEqual(readdirSync(join(runsDir, A, 'raw')).sort(), ['report-1.json', 'report-2.json']);
});

test('relatório com token de outra tentativa e sessão alheia ⇒ correlação discordante', async () => {
  const response = await post(`/session/report?t=${b.report}`, { session_id: 'sA', chat: [] });
  assert.equal(response.status, 200);
  assert.equal(lab.evidenceOf(B).reports[0].correlation.outcome, 'TOKEN_DISAGREES');
});

test('status da Twilio: token por tentativa + assinatura', async () => {
  const sid = `CA${'a'.repeat(32)}`;
  await fetch(url(ctl, `/attempts/${A}`), {
    method: 'PATCH',
    body: JSON.stringify({ callSid: sid }),
  });
  const path = `/twilio/status?t=${a.status}`;
  const params = { CallSid: sid, CallStatus: 'completed', CallDuration: '61' };
  const send = (signature) =>
    fetch(url(pub, path), {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'x-twilio-signature': signature,
      },
      body: new URLSearchParams(params).toString(),
    });
  assert.equal(
    (await send(twilioSignature(AUTH, new URL(path, PUBLIC).toString(), params))).status,
    200,
  );
  assert.equal((await send('assinatura-falsa')).status, 403);
  const events = lab.evidenceOf(A).twilioEvents;
  assert.deepEqual(
    events.map((e) => [e.sigCheck, e.callSidMatches, e.CallStatus]),
    [
      ['VALID', true, 'completed'],
      ['INVALID', true, 'completed'],
    ],
  );
});

test('revogação no controle recusa novas chamadas de ferramenta', async () => {
  await fetch(url(ctl, `/attempts/${B}/revoke`), { method: 'POST' });
  assert.equal(
    (await post('/tool/vap_find_slots', { session_id: 'sB' }, { [TOOL_CREDENTIAL_HEADER]: b.tool }))
      .status,
    401,
  );
});

test('nenhum segredo nos arquivos de evidência redigida nem no registro', () => {
  const secrets = [AUTH, ...Object.values(a), ...Object.values(b)];
  for (const file of [
    join(runsDir, A, 'summary.json'),
    join(runsDir, B, 'summary.json'),
    join(runsDir, 'lab.jsonl'),
  ]) {
    const text = readFileSync(file, 'utf8');
    for (const secret of secrets)
      assert.equal(text.includes(secret), false, `${file} contém segredo`);
  }
});
