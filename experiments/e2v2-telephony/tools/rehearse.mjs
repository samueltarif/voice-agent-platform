/**
 * E2-V2 — ENSAIO A SECO (sem rede externa, sem custo): sobe o laboratório
 * em portas locais efêmeras e simula, por HTTP, o que a Millis e a Twilio
 * fariam na L1, na L2 e no cruzamento entre sessões, conferindo a evidência.
 * Uso: node tools/rehearse.mjs   (sai com código 1 se algo divergir)
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildAgentCreateBody } from '../src/agent-spec.mjs';
import { issueAttemptSecrets } from '../src/credentials.mjs';
import { EXPERIMENTS } from '../src/experiments.mjs';
import { createLabClient } from '../src/lab-client.mjs';
import { createControlServer } from '../webhook/control.mjs';
import { createLabServer } from '../webhook/lab-server.mjs';
import { createLabState } from '../webhook/lab-state.mjs';

const listen = (server) =>
  new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
const runsDir = mkdtempSync(join(tmpdir(), 'e2v2-ensaio-'));
// Temporário removido ao sair (inclusive em erro); `E2V2_KEEP_REHEARSAL=1` preserva para inspeção.
const keep = process.env.E2V2_KEEP_REHEARSAL === '1';
process.on('exit', () => {
  if (!keep) rmSync(runsDir, { recursive: true, force: true });
});
const lab = createLabState({ runsDir, slowReplyMs: 10 });
const pub = await listen(createLabServer(lab));
const ctl = await listen(createControlServer(lab));
const publicBase = `http://127.0.0.1:${pub.address().port}`;
const control = createLabClient(`http://127.0.0.1:${ctl.address().port}`);
const checks = [];
const check = (name, ok) => checks.push({ name, ok: Boolean(ok) });

async function prepare(exp, attemptId) {
  const { plain, registration } = issueAttemptSecrets({ ttlSeconds: 900 });
  await control.register({
    attemptId,
    experimentId: exp.id,
    ...registration,
    toolScenario: exp.toolScenario,
    reportReplies: exp.reportReplies,
    redact: Object.values(plain),
  });
  const ctx = {
    attemptId,
    baseUrl: 'https://tunel.example.com/',
    secrets: plain,
    voice: { provider: 'elevenlabs', voice_id: 'v' },
  };
  return { plain, body: buildAgentCreateBody(exp, ctx) };
}

/** O que a Millis faria: chama a ferramenta com o cabeçalho configurado no agente. */
async function millisTool(agent, name, sessionId, args = {}) {
  const tool = agent.config.tools.find((item) => item.name === name);
  const response = await fetch(`${publicBase}/tool/${name}`, {
    method: tool.method,
    headers: { 'content-type': 'application/json', ...tool.header },
    body: JSON.stringify({ ...args, session_id: sessionId }),
  });
  return { status: response.status, body: await response.json() };
}

async function millisReport(agent, body) {
  const hook = agent.config.session_data_webhook;
  const target = new URL(typeof hook === 'string' ? hook : hook.url);
  const headers = typeof hook === 'string' ? {} : hook.headers;
  const response = await fetch(`${publicBase}${target.pathname}${target.search}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  return response.status;
}

const L1 = '1e2a0000-0000-4000-8000-000000000001';
const L2 = '1e2a0000-0000-4000-8000-000000000002';
const l1 = await prepare(EXPERIMENTS.L1, L1);
const l2 = await prepare(EXPERIMENTS.L2, L2);
await control.patch(L1, { agentId: 'agente-l1' });

const lead = await millisTool(l1.body, 'vap_record_lead_data', 'sessao-1', {
  name: 'Roberto Lima',
  company: 'Gases Sul Indústria Ltda',
  role: 'Gerente de Manutenção',
  phone: '11955550123',
  email: 'roberto.lima@gasessul.exemplo.com.br',
  productsOfInterest: 'manômetros, calibração',
  need: 'Trocar manômetros da linha de oxigênio',
});
check(
  'L1 Qualitec: dados de qualificação validados e registrados',
  lead.body.result === 'RECORDED',
);
const offer = await millisTool(l1.body, 'vap_find_slots', 'sessao-1');
check(
  'L1 oferta no formato da VAP',
  offer.body.status === 'OFFERED' && offer.body.options.length === 3,
);
const booked = await millisTool(l1.body, 'vap_request_booking', 'sessao-1', {
  listRevision: 1,
  option: 2,
  leadConfirmation: 'Sim.',
});
check('L1 pedido fica pendente', booked.body.status === 'PENDING_CONFIRMATION');
check(
  'sessão de outra tentativa ⇒ ambíguo (409, quarentena)',
  (await millisTool(l2.body, 'vap_find_slots', 'sessao-1')).status === 409,
);
check(
  'L1 relatório objeto com cabeçalho aceito',
  (await millisReport(l1.body, { session_id: 'sessao-1', agent_id: 'agente-l1', chat: [] })) ===
    200,
);
const optOut = await millisTool(l2.body, 'vap_record_opt_out', 'sessao-2', {
  leadPhrase: 'Não me ligue mais',
});
check('L2 credencial em quarentena após ambiguidade', optOut.status === 409);
check(
  'L2 relatório: 1ª entrega 500',
  (await millisReport(l2.body, { session_id: 'sessao-2', chat: [] })) === 500,
);
check(
  'L2 relatório: reentrega 200',
  (await millisReport(l2.body, { session_id: 'sessao-2', chat: [] })) === 200,
);
const s1 = await control.get(L1);
check(
  'L1 evidência redigida sem dados pessoais',
  !JSON.stringify(s1).includes('Roberto') && s1.attempt.leadData.missing.length === 0,
);
const s2 = await control.get(L2);
check(
  'L1 correlação por session_id e agent_id',
  s1.evidence.reports[0].correlation.via.join() === 'session_id,agent_id',
);
check(
  'L1 relatório: token na URL E cabeçalho, ambos válidos',
  s1.evidence.reports[0].headerAuth === 'VALID' && s1.evidence.reports[0].queryAuth === 'VALID',
);
check('L2 duplicidade detectada', s2.evidence.reports[1].duplicate === true);

pub.close();
ctl.close();
for (const { name, ok } of checks) console.log(`${ok ? 'OK   ' : 'FALHA'} ${name}`);
console.log(
  keep
    ? `Evidência do ensaio (preservada): ${runsDir}`
    : 'Evidência temporária do ensaio removida.',
);
process.exitCode = checks.every((item) => item.ok) ? 0 : 1;
