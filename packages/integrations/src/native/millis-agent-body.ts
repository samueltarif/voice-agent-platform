import type { TemporaryAgentSpec, TemporaryAgentTool } from '@voice-agent/contracts';

/**
 * B2-3 — corpo do `POST /agents` da Millis (OpenAPI oficial: `name` +
 * `config`), na forma usada nas ligações supervisionadas do Bloco 1, com uma
 * diferença obrigatória (DEC-084): as ferramentas NÃO usam
 * `include_metadata` — a correlação vem SÓ da credencial por tentativa no
 * cabeçalho, e o relatório deixa de divergir em `function_calls[].params`.
 */
export const MILLIS_TOOL_CREDENTIAL_HEADER = 'x-vap-attempt-credential';
export const MILLIS_REPORT_TOKEN_QUERY = 't';

/** Nomes sem ponto exigidos pelo fornecedor ↔ nomes canônicos da VAP. */
export const MILLIS_TOOL_NAMES: ReadonlyMap<string, string> = new Map([
  ['vap_find_slots', 'scheduling.find_slots'],
  ['vap_request_booking', 'scheduling.request_booking'],
  ['vap_record_opt_out', 'lead.record_opt_out'],
  ['vap_record_outcome', 'lead.record_outcome'],
]);

const CANONICAL_TO_MILLIS = new Map([...MILLIS_TOOL_NAMES].map(([m, c]) => [c, m]));

export function millisToolNameOf(canonicalName: string): string | null {
  return CANONICAL_TO_MILLIS.get(canonicalName) ?? null;
}

function toolBody(spec: TemporaryAgentSpec, tool: TemporaryAgentTool) {
  const name = millisToolNameOf(tool.canonicalName);
  if (!name) throw new Error(`ferramenta sem mapeamento para a Millis: ${tool.canonicalName}`);
  const webhook = new URL(`${spec.toolEndpointBase.replace(/\/$/, '')}/${name}`);
  return {
    name,
    description: tool.description,
    params: tool.params.map((p) => ({ ...p })),
    webhook: webhook.toString(),
    method: 'POST',
    header: { [MILLIS_TOOL_CREDENTIAL_HEADER]: spec.toolCredential },
    response_mode: 'flexible',
    timeout: 5,
  };
}

export function buildMillisAgentBody(spec: TemporaryAgentSpec): Record<string, unknown> {
  const config: Record<string, unknown> = {
    prompt: spec.prompt,
    voice: { provider: spec.voice.provider, voice_id: spec.voice.voiceId },
    language: spec.languageCode,
    first_message: spec.firstMessage,
    tools: spec.tools.map((tool) => toolBody(spec, tool)),
    session_timeout: {
      max_duration: spec.maxDurationSeconds,
      max_idle: spec.maxIdleSeconds,
      message: 'Vou encerrar a ligação por falta de resposta. Até logo.',
    },
    session_data_webhook: spec.reportEndpointUrl,
    flow: { interruption: { allowed: true, keep_interruption_message: true } },
  };
  if (spec.llmModel) config.llm = { model: spec.llmModel };
  return { name: spec.name, config };
}
