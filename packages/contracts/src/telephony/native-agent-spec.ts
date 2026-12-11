import {
  agentConfigurationSnapshotV1Schema,
  type AgentConfigurationSnapshotV1,
} from '../agents/agent-configuration-v1.js';
import {
  LEAD_RECORD_OPT_OUT_TOOL,
  LEAD_RECORD_OUTCOME_TOOL,
} from '../scheduling/lead-agent-port.js';
import {
  SCHEDULING_FIND_SLOTS_TOOL,
  SCHEDULING_REQUEST_BOOKING_TOOL,
} from '../scheduling/scheduling-agent-port.js';
import type { TemporaryAgentSpec, TemporaryAgentTool } from './native-telephony-ports.js';

/**
 * B2-3 — snapshot PUBLICADO → agente temporário (determinístico: mesma
 * versão, mesmo prompt). Só as ferramentas da E2 têm ponte na telefonia
 * nativa; uma versão que publique outra ferramenta é recusada (o agente não
 * pode prometer o que não executa). A configuração comercial completa
 * (persona, voz, coleta) é da B2-4.
 */
const NATIVE_TOOLS: Readonly<Record<string, TemporaryAgentTool>> = {
  [SCHEDULING_FIND_SLOTS_TOOL]: {
    canonicalName: SCHEDULING_FIND_SLOTS_TOOL,
    description:
      'Consulta horários disponíveis. Devolve listRevision e opções numeradas, cada uma com a confirmationQuestion que deve ser lida literalmente.',
    params: [
      { name: 'day', type: 'string', description: 'Dia AAAA-MM-DD (opcional)', required: false },
    ],
  },
  [SCHEDULING_REQUEST_BOOKING_TOOL]: {
    canonicalName: SCHEDULING_REQUEST_BOOKING_TOOL,
    description:
      'Use SOMENTE depois de ler a confirmationQuestion da opção e a pessoa aceitar claramente. Não marca a reunião: registra um pedido pendente.',
    params: [
      {
        name: 'listRevision',
        type: 'number',
        description: 'listRevision devolvido',
        required: true,
      },
      { name: 'option', type: 'number', description: 'Número da opção (1 a 3)', required: true },
      { name: 'leadConfirmation', type: 'string', description: 'Frase de aceite', required: true },
    ],
  },
  [LEAD_RECORD_OPT_OUT_TOOL]: {
    canonicalName: LEAD_RECORD_OPT_OUT_TOOL,
    description: 'Use assim que a pessoa pedir para não receber mais ligações.',
    params: [
      { name: 'leadPhrase', type: 'string', description: 'Frase da pessoa', required: false },
    ],
  },
  [LEAD_RECORD_OUTCOME_TOOL]: {
    canonicalName: LEAD_RECORD_OUTCOME_TOOL,
    description: 'Propõe o resultado da conversa: CONTACTED, QUALIFIED ou NOT_INTERESTED.',
    params: [
      { name: 'outcome', type: 'string', description: 'Resultado proposto', required: true },
    ],
  },
};

const TONES: Readonly<Record<AgentConfigurationSnapshotV1['persona']['tone'], string>> = {
  FORMAL: 'formal',
  CASUAL: 'descontraído',
  EMPATHETIC: 'empático',
  OBJECTIVE: 'objetivo',
};

export function renderNativeAgentPrompt(snapshot: AgentConfigurationSnapshotV1): string {
  const { persona, rules, playbook } = snapshot;
  const lines = [
    `Você é ${persona.role} da empresa ${persona.companyName}. Objetivo: ${persona.objective}.`,
    `Tom: ${TONES[persona.tone]}. Faça uma pergunta por vez e não invente preço, prazo ou especificação.`,
    ...rules.conversational.map((rule) => `- ${rule}`),
    ...(rules.deterministic.operatingHours
      ? [`Horário de atendimento: ${rules.deterministic.operatingHours}.`]
      : []),
    ...(playbook?.stages ?? []).map((stage, i) => `Etapa ${i + 1} — ${stage.name}: ${stage.goal}.`),
    `Se não souber responder: "${persona.fallbackPhrase}". Ao encerrar: "${persona.closingPhrase}".`,
  ];
  return lines.join('\n');
}

export interface NativeAgentDeployment {
  readonly voice: { readonly provider: string; readonly voiceId: string };
  readonly llmModel?: string | undefined;
  readonly maxDurationSeconds: number;
  readonly maxIdleSeconds: number;
  readonly toolEndpointBase: string;
}

export type NativeAgentSpecResult =
  | { readonly kind: 'SPEC'; readonly spec: TemporaryAgentSpec }
  | { readonly kind: 'REFUSED'; readonly reason: 'INVALID_SNAPSHOT' | 'UNSUPPORTED_TOOLS' };

export function buildNativeAgentSpec(input: {
  readonly configuration: unknown;
  readonly attemptId: string;
  readonly deployment: NativeAgentDeployment;
  readonly secrets: { readonly toolCredential: string; readonly reportEndpointUrl: string };
}): NativeAgentSpecResult {
  const parsed = agentConfigurationSnapshotV1Schema.safeParse(input.configuration);
  if (!parsed.success) return { kind: 'REFUSED', reason: 'INVALID_SNAPSHOT' };
  const snapshot = parsed.data;
  const toolNames = snapshot.tools ?? [];
  if (toolNames.some((name) => !NATIVE_TOOLS[name])) {
    return { kind: 'REFUSED', reason: 'UNSUPPORTED_TOOLS' };
  }
  const { deployment } = input;
  const spec: TemporaryAgentSpec = {
    name: `VAP-${input.attemptId}`,
    prompt: renderNativeAgentPrompt(snapshot),
    firstMessage: snapshot.persona.greetingPhrase,
    languageCode: snapshot.voice.languageCode,
    voice: deployment.voice,
    llmModel: deployment.llmModel,
    maxDurationSeconds: deployment.maxDurationSeconds,
    maxIdleSeconds: deployment.maxIdleSeconds,
    tools: toolNames.map((name) => NATIVE_TOOLS[name]!),
    toolEndpointBase: deployment.toolEndpointBase,
    toolCredential: input.secrets.toolCredential,
    reportEndpointUrl: input.secrets.reportEndpointUrl,
  };
  return { kind: 'SPEC', spec };
}
