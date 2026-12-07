/**
 * E2-V2 — corpo do `POST /agents` da Millis (OpenAPI oficial: `name` +
 * `config` com `prompt` e `voice` obrigatórios) para o agente TEMPORÁRIO de
 * uma tentativa (Opção A, DEC-073). Ferramentas com as mesmas semânticas da
 * E2 da VAP; nomes sem ponto (mapeados para os nomes da VAP na análise).
 * Nenhum dado real: lead fictício, horários fictícios, sem efeito comercial.
 */
import { NATURALNESS_PROFILES } from './experiments.mjs';
import { REPORT_CREDENTIAL_HEADER, TOOL_CREDENTIAL_HEADER } from './credentials.mjs';

export const TOOL_NAMES = Object.freeze({
  vap_find_slots: 'scheduling.find_slots',
  vap_request_booking: 'scheduling.request_booking',
  vap_record_opt_out: 'lead.record_opt_out',
});
export const REPORT_PATH = '/session/report';
export const EXTRA_PROMPT_PATH = '/session/extra-prompt';
export const toolPath = (name) => `/tool/${name}`;

const PROMPT = [
  'Você é a assistente de TESTE da plataforma VAP, falando português do Brasil, em uma ligação',
  'supervisionada com um operador da própria equipe. Nada nesta conversa tem efeito real.',
  'Objetivo: oferecer uma reunião de apresentação fictícia.',
  'Para horários, use a ferramenta vap_find_slots e ofereça SOMENTE as opções devolvidas.',
  'Depois que a pessoa escolher uma opção, fale a confirmationQuestion dessa opção exatamente',
  'como veio, como uma fala própria, sem nada antes nem depois, e espere a resposta.',
  'Só chame vap_request_booking se a pessoa aceitar claramente; informe listRevision, a opção e',
  'a frase de aceite. Nunca diga que a reunião está marcada: diga apenas o texto devolvido.',
  'Se a pessoa pedir para não receber mais ligações, chame vap_record_opt_out imediatamente,',
  'diga o texto devolvido e não ofereça mais nada.',
  'Se uma ferramenta devolver result TECHNICAL_ERROR ou falhar, diga que não conseguiu consultar',
  'agora; NUNCA diga que não há horários por causa de uma falha.',
].join(' ');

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

function tools(ctx) {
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
  const config = {
    prompt: PROMPT,
    voice: ctx.voice,
    language: 'pt-BR',
    first_message:
      'Olá! Aqui é a assistente de teste da VAP. Posso te oferecer um horário de reunião?',
    tools: tools(ctx),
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
