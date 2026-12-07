/**
 * E2-V2 — definição dos experimentos (proposta aprovada para preparação em
 * 07/12/2026). Cada ligação cobre várias capacidades (C1–C11; C11 = coleta
 * estruturada de dados de qualificação, só na persona Qualitec). Nada aqui
 * disca: `tools/run.mjs` só executa com o portão de armamento (`guard.mjs`).
 *
 * Duração e custo são limitados estruturalmente: `timeLimitSeconds` vai para
 * o `TimeLimit` da Twilio e para `session_timeout.max_duration` da Millis;
 * `reserveUsd` é a reserva exigida pelo orçamento antes de iniciar.
 */

/**
 * Perfis EXPLORATÓRIOS de naturalidade (L2/L3; requisito de 30/11), só com
 * campos de `flow` cujo esquema e unidade a OpenAPI oficial documenta:
 * `response_delay.generic_delay` (ms) e `auto_fill_responses`
 * (`response_gap_threshold` em ms + frases). `vad_threshold` fica FORA: está
 * fora de `flow` e sem faixa documentada — um valor errado poderia impedir a
 * detecção da fala e arruinar os objetivos principais da ligação (C2/C3).
 * Preenchimento neutro: nunca anuncia resultado de ferramenta.
 */
export const NATURALNESS_PROFILES = Object.freeze({
  BASE: null,
  A_CALMO: { response_delay: { generic_delay: 700 } },
  B_DINAMICO: {
    response_delay: { generic_delay: 100 },
    auto_fill_responses: { response_gap_threshold: 1500, messages: ['Um instante.'] },
  },
});

const base = {
  ringTimeoutSeconds: 25,
  timeLimitSeconds: 240,
  reserveUsd: 1.5,
  maxIdleSeconds: 20,
  agentTerminateCall: false,
  extraPromptWebhook: false,
  reportWebhookShape: 'string',
  naturalness: 'BASE',
  persona: 'GENERIC',
  inactivityIdleSeconds: 8,
  toolScenario: { findSlots: ['OFFERED'], requestBooking: 'PENDING', optOut: 'RECORDED' },
  reportReplies: ['OK'],
};

export const EXPERIMENTS = Object.freeze({
  L1: {
    ...base,
    id: 'L1',
    title: 'Prospecção B2B Qualitec (Camila) com agente temporário — fluxo completo',
    capabilities: ['C1', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C11'],
    persona: 'QUALITEC_CAMILA',
    timeLimitSeconds: 360,
    maxIdleSeconds: 25,
    inactivityIdleSeconds: 10,
    extraPromptWebhook: true,
    reportWebhookShape: 'object',
    expectedEnd: 'user-ended (operador desliga)',
  },
  L2: {
    ...base,
    id: 'L2',
    title: 'Opt-out explícito, encerramento pelo agente, retentativa do relatório',
    capabilities: ['C2', 'C3', 'C4', 'C6', 'C10'],
    timeLimitSeconds: 210,
    agentTerminateCall: true,
    naturalness: 'A_CALMO',
    reportReplies: ['FAIL_500', 'OK'],
    expectedEnd: 'agent-ended (agente encerra após o opt-out)',
  },
  L3: {
    ...base,
    id: 'L3',
    title: 'Erro de ferramenta, interrupção e silêncio até o encerramento',
    capabilities: ['C2', 'C3', 'C8', 'C10'],
    naturalness: 'B_DINAMICO',
    toolScenario: {
      findSlots: ['TECHNICAL_ERROR', 'OFFERED'],
      requestBooking: 'PENDING',
      optOut: 'RECORDED',
    },
    reportReplies: ['SLOW', 'OK'],
    expectedEnd: 'timeout (silêncio do operador até max_idle)',
  },
  L4: {
    ...base,
    id: 'L4',
    title: 'Ligação não atendida',
    capabilities: ['C3', 'C9'],
    ringTimeoutSeconds: 15,
    timeLimitSeconds: 60,
    reserveUsd: 0.5,
    expectedEnd: 'no-answer/busy na Twilio; relatório da Millis possivelmente ausente',
  },
  L5: {
    ...base,
    id: 'L5',
    title: 'CONTINGÊNCIA — repetição dirigida da capacidade inconclusiva (persona da L1)',
    persona: 'QUALITEC_CAMILA',
    timeLimitSeconds: 360,
    maxIdleSeconds: 25,
    inactivityIdleSeconds: 10,
    capabilities: ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7'],
    contingencyOnly: true,
    expectedEnd: 'conforme a capacidade a repetir (definida antes, por escrito)',
  },
});

export function experiment(id) {
  const found = EXPERIMENTS[id];
  if (!found) throw new Error(`experimento desconhecido: ${id}`);
  return found;
}
