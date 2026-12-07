import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TOOL_NAMES, buildAgentCreateBody } from '../src/agent-spec.mjs';
import { REPORT_CREDENTIAL_HEADER, TOOL_CREDENTIAL_HEADER } from '../src/credentials.mjs';
import { EXPERIMENTS } from '../src/experiments.mjs';
import { buildStreamTwiml, millisStreamUrl } from '../src/twiml.mjs';

const ctx = {
  attemptId: '11111111-2222-4333-8444-555555555555',
  baseUrl: 'https://tunel.example.com/',
  secrets: { tool: 'T'.repeat(43), report: 'R'.repeat(43), status: 'S'.repeat(43) },
  voice: { provider: 'elevenlabs', voice_id: 'voz-teste' },
  llmModel: null,
};

test('L1: ferramentas POST com credencial da tentativa, relatório objeto, prompt extra', () => {
  const { name, config } = buildAgentCreateBody(EXPERIMENTS.L1, ctx);
  assert.match(name, /^E2V2-TESTE-L1-11111111$/);
  assert.deepEqual(
    config.tools.map((t) => t.name),
    ['vap_record_lead_data', 'vap_find_slots', 'vap_request_booking', 'vap_record_opt_out'],
  );
  assert.deepEqual(Object.keys(TOOL_NAMES).sort(), config.tools.map((t) => t.name).sort());
  for (const tool of config.tools) {
    assert.equal(tool.method, 'POST');
    assert.deepEqual(tool.header, { [TOOL_CREDENTIAL_HEADER]: ctx.secrets.tool });
    assert.equal(tool.include_metadata, true);
    assert.ok(tool.webhook.startsWith('https://tunel.example.com/tool/'));
    assert.equal(tool.webhook.includes(ctx.secrets.tool), false);
  }
  assert.deepEqual(config.session_data_webhook, {
    url: `https://tunel.example.com/session/report?t=${ctx.secrets.report}`,
    headers: { [REPORT_CREDENTIAL_HEADER]: ctx.secrets.report },
  });
  assert.ok(
    config.extra_prompt_webhook.startsWith('https://tunel.example.com/session/extra-prompt?t='),
  );
  assert.equal(config.session_timeout.max_duration, EXPERIMENTS.L1.timeLimitSeconds);
  assert.equal(config.flow.agent_terminate_call, undefined);
  assert.equal(config.flow.response_delay, undefined);
  assert.equal(config.language, 'pt-BR');
  assert.match(config.prompt, /confirmationQuestion dessa opção exatamente/);
});

test('L1 Qualitec: Camila se apresenta, uma pergunta por vez, dados antes dos horários', () => {
  const { config } = buildAgentCreateBody(EXPERIMENTS.L1, ctx);
  assert.match(
    config.first_message,
    /^Olá, aqui é a Camila, assistente virtual da Qualitec Instrumentos de Medição\./,
  );
  assert.match(config.first_message, /minutinho para conversarmos\?$/);
  for (const rule of [
    /UMA pergunta por vez/,
    /não invente preços, especificações, prazos nem estoque/,
    /se recusar a conversa .* encerre com educação, sem insistir/,
    /se a pessoa interromper, pare e escute/,
    /criogenia, gases\s+industriais, óleo e gás, açúcar e álcool, energia/,
    /nada é gravado em CRM e nenhuma reunião real é marcada/,
  ]) {
    assert.match(config.prompt, rule);
  }
  const order = ['vap_record_lead_data com', 'Proponha uma reunião', 'numa ÚNICA fala'];
  const positions = order.map((text) => config.prompt.indexOf(text));
  assert.ok(
    positions.every((p, i) => p > 0 && (i === 0 || p > positions[i - 1])),
    'ordem do roteiro',
  );
  const leadTool = config.tools[0];
  assert.deepEqual(
    leadTool.params.map((p) => p.name),
    ['name', 'company', 'role', 'phone', 'email', 'productsOfInterest', 'need'],
  );
  assert.ok(leadTool.params.every((p) => p.type === 'string' && p.required === false));
  assert.equal(config.session_timeout.max_duration, 360);
  assert.equal(config.flow.inactivity_handling.idle_time, 10);
});

test('L2, L3 e L4 continuam com o agente genérico de 3 ferramentas (objetivos inalterados)', () => {
  for (const exp of [EXPERIMENTS.L2, EXPERIMENTS.L3, EXPERIMENTS.L4]) {
    const { config } = buildAgentCreateBody(exp, ctx);
    assert.equal(config.tools.length, 3, exp.id);
    assert.doesNotMatch(config.prompt, /Qualitec/, exp.id);
  }
});

test('L2: encerramento pelo agente e perfil A; fallback remove só o perfil', () => {
  const { config } = buildAgentCreateBody(EXPERIMENTS.L2, ctx);
  assert.equal(config.flow.agent_terminate_call.enabled, true);
  assert.deepEqual(config.flow.response_delay, { generic_delay: 700 });
  assert.equal(config.vad_threshold, undefined);
  assert.equal(config.flow.vad_threshold, undefined);
  assert.equal(typeof config.session_data_webhook, 'string');
  assert.equal(config.extra_prompt_webhook, undefined);
  const fallback = buildAgentCreateBody(EXPERIMENTS.L2, ctx, { naturalness: false }).config;
  assert.equal(fallback.flow.response_delay, undefined);
  assert.equal(fallback.flow.agent_terminate_call.enabled, true);
});

test('L3: perfil B e primeira consulta com falha técnica', () => {
  const { config } = buildAgentCreateBody(EXPERIMENTS.L3, ctx);
  assert.deepEqual(config.flow.response_delay, { generic_delay: 100 });
  assert.deepEqual(config.flow.auto_fill_responses, {
    response_gap_threshold: 1500,
    messages: ['Um instante.'],
  });
  assert.deepEqual(EXPERIMENTS.L3.toolScenario.findSlots, ['TECHNICAL_ERROR', 'OFFERED']);
  assert.deepEqual(EXPERIMENTS.L3.reportReplies, ['SLOW', 'OK']);
});

test('voz é obrigatória', () => {
  assert.throws(() => buildAgentCreateBody(EXPERIMENTS.L1, { ...ctx, voice: {} }), /voz/);
});

test('TwiML: Stream wss para twilio_inbound, parâmetros sem segredo e escapados', () => {
  const streamUrl = millisStreamUrl({
    millisWsBase: 'wss://api-west.millis.ai:8080',
    publicKey: 'pk_1',
    agentId: 'ag-2',
  });
  assert.equal(streamUrl, 'wss://api-west.millis.ai:8080/twilio_inbound/pk_1/ag-2');
  const twiml = buildStreamTwiml({
    streamUrl,
    parameters: { vap_attempt: ctx.attemptId, vap_experiment: 'L1' },
  });
  assert.equal(
    twiml,
    `<Response><Connect><Stream url="${streamUrl}"><Parameter name="vap_attempt" value="${ctx.attemptId}"/><Parameter name="vap_experiment" value="L1"/></Stream></Connect></Response>`,
  );
  assert.throws(
    () => buildStreamTwiml({ streamUrl, parameters: { x: 'a"><Hangup/>' } }),
    /inválido/,
  );
  assert.throws(
    () =>
      millisStreamUrl({ millisWsBase: 'https://api-west.millis.ai', publicKey: 'p', agentId: 'a' }),
    /wss/,
  );
  assert.throws(() =>
    millisStreamUrl({ millisWsBase: 'wss://x', publicKey: '../p', agentId: 'a' }),
  );
});
