/**
 * E2-V2 — corpo do `POST /agents` da Millis (OpenAPI oficial: `name` +
 * `config` com `prompt` e `voice` obrigatórios) para o agente TEMPORÁRIO de
 * uma tentativa (Opção A, DEC-073). Ferramentas com as mesmas semânticas da
 * E2 da VAP; nomes sem ponto (mapeados para os nomes da VAP na análise).
 * Nenhum dado real: lead fictício, horários fictícios, sem efeito comercial.
 */
import { NATURALNESS_PROFILES } from './experiments.mjs';
import { persona } from './personas.mjs';
import { REPORT_CREDENTIAL_HEADER, TOOL_CREDENTIAL_HEADER } from './credentials.mjs';

export const TOOL_NAMES = Object.freeze({
  vap_find_slots: 'scheduling.find_slots',
  vap_request_booking: 'scheduling.request_booking',
  vap_record_opt_out: 'lead.record_opt_out',
  /** Só no experimento (L1 Qualitec): coleta estruturada; não existe na VAP. */
  vap_record_lead_data: 'e2v2.record_lead_data',
});
export const REPORT_PATH = '/session/report';
export const EXTRA_PROMPT_PATH = '/session/extra-prompt';
export const toolPath = (name) => `/tool/${name}`;

function tool(name, description, params, ctx) {
  return {
    name,
    description,
    params,
    webhook: new URL(toolPath(name), ctx.baseUrl).toString(),
    method: 'POST',
    header: { [TOOL_CREDENTIAL_HEADER]: ctx.secrets.tool },
    include_metadata: true,
    response_mode: 'flexible',
    timeout: 5,
  };
}

const LEAD_DATA_TOOL = (ctx) =>
  tool(
    'vap_record_lead_data',
    'Registra os dados de qualificação coletados (aceita envio parcial). Devolve accepted, invalid e missing: peça de novo só os campos inválidos ou faltantes, um por vez. Não substitui a confirmação do agendamento.',
    [
      { name: 'name', type: 'string', description: 'Nome da pessoa', required: false },
      { name: 'company', type: 'string', description: 'Empresa', required: false },
      { name: 'role', type: 'string', description: 'Cargo', required: false },
      {
        name: 'phone',
        type: 'string',
        description: 'Telefone com DDD, só dígitos',
        required: false,
      },
      { name: 'email', type: 'string', description: 'E-mail normalizado (com @)', required: false },
      {
        name: 'productsOfInterest',
        type: 'string',
        description: 'Produtos ou serviços de interesse, separados por vírgula',
        required: false,
      },
      {
        name: 'need',
        type: 'string',
        description: 'Necessidade identificada, em uma frase',
        required: false,
      },
    ],
    ctx,
  );

function tools(ctx, withLeadData) {
  const scheduling = schedulingTools(ctx);
  return withLeadData ? [LEAD_DATA_TOOL(ctx), ...scheduling] : scheduling;
}

function schedulingTools(ctx) {
  return [
    tool(
      'vap_find_slots',
      'Consulta horários FICTÍCIOS. Devolve result, listRevision e opções numeradas, cada uma com a confirmationQuestion canônica. result TECHNICAL_ERROR = falha (não é falta de horários).',
      [
        {
          name: 'day',
          type: 'string',
          description: 'Dia desejado AAAA-MM-DD (opcional)',
          required: false,
        },
      ],
      ctx,
    ),
    tool(
      'vap_request_booking',
      'Use SOMENTE depois de ler a confirmationQuestion da opção escolhida e a pessoa aceitar claramente. NÃO marca a reunião: registra um pedido pendente.',
      [
        {
          name: 'listRevision',
          type: 'number',
          description: 'listRevision devolvido',
          required: true,
        },
        { name: 'option', type: 'number', description: 'Número da opção (1 a 3)', required: true },
        {
          name: 'leadConfirmation',
          type: 'string',
          description: 'Frase de aceite da pessoa',
          required: true,
        },
      ],
      ctx,
    ),
    tool(
      'vap_record_opt_out',
      'Use assim que a pessoa pedir para não receber mais ligações. Informe a frase dita.',
      [{ name: 'leadPhrase', type: 'string', description: 'Frase da pessoa', required: false }],
      ctx,
    ),
  ];
}

function reportWebhook(ctx, shape) {
  const url = new URL(REPORT_PATH, ctx.baseUrl);
  url.searchParams.set('t', ctx.secrets.report);
  if (shape === 'string') return url.toString();
  return { url: url.toString(), headers: { [REPORT_CREDENTIAL_HEADER]: ctx.secrets.report } };
}

function flow(exp) {
  const out = {
    interruption: { allowed: true, keep_interruption_message: true },
    inactivity_handling: {
      idle_time: exp.inactivityIdleSeconds,
      message: 'Você ainda está aí?',
    },
  };
  if (exp.agentTerminateCall) {
    out.agent_terminate_call = {
      enabled: true,
      instruction: 'Encerre a ligação depois de registrar um pedido de não receber mais ligações.',
      messages: ['Obrigado. Até logo.'],
    };
  }
  const profile = NATURALNESS_PROFILES[exp.naturalness];
  if (profile) Object.assign(out, profile);
  return out;
}

/**
 * @param exp experimento (`experiments.mjs`)
 * @param ctx `{ attemptId, baseUrl, secrets, voice, llmModel }`
 * @param options `{ naturalness: true }` — `false` remove o perfil (fallback em 422)
 */
export function buildAgentCreateBody(exp, ctx, options = { naturalness: true }) {
  if (!ctx.voice?.provider || !ctx.voice?.voice_id) throw new Error('voz do agente não definida');
  const effective = options.naturalness ? exp : { ...exp, naturalness: 'BASE' };
  const agentPersona = persona(exp.persona);
  const config = {
    prompt: agentPersona.prompt,
    voice: ctx.voice,
    language: 'pt-BR',
    first_message: agentPersona.firstMessage,
    tools: tools(ctx, agentPersona.leadData),
    session_timeout: {
      max_duration: exp.timeLimitSeconds,
      max_idle: exp.maxIdleSeconds,
      message: 'Vou encerrar a ligação por falta de resposta. Até logo.',
    },
    session_data_webhook: reportWebhook(ctx, exp.reportWebhookShape),
    flow: flow(effective),
  };
  if (ctx.llmModel) config.llm = { model: ctx.llmModel };
  if (exp.extraPromptWebhook) {
    const url = new URL(EXTRA_PROMPT_PATH, ctx.baseUrl);
    url.searchParams.set('t', ctx.secrets.report);
    config.extra_prompt_webhook = url.toString();
  }
  return { name: `E2V2-TESTE-${exp.id}-${ctx.attemptId.slice(0, 8)}`, config };
}
