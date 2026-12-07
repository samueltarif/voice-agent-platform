/**
 * E2-V2 / B2-0 — relatório SINTÉTICO adversarial (nenhum dado real), no formato
 * observado nos relatórios telefônicos, com dados pessoais e segredos plantados
 * em todos os pontos de risco, e um par `chat` × `function_calls` divergente
 * (chave extra de metadados e tipo diferente) para reproduzir o mismatch.
 */
const SID = `CA${'7'.repeat(32)}`;
const TOKEN = 'tokEN_secreto_ABCDEFGHIJKLMNOPQRSTUVWX';
export const PLANTED = Object.freeze({
  strings: [
    'Roberto Lima',
    'roberto.lima@gasessul.exemplo.com.br',
    '11955550123',
    '+5511955550123',
    'pode confirmar, pode confirmar',
    'Gases Sul Indústria Ltda',
    TOKEN,
    SID,
    '3f2b9c1e-1111-4222-8333-944455556666',
    'agente-temporario-xyz',
    'https://lab.example.com/session/report?t=',
    'https://gravacoes.example.com/a.mp3',
    'Prompt secreto da Camila',
    'E2V2-TESTE-L2-3f2b9c1e',
    'Rua das Flores 123',
  ],
  numbers: [5511955550123, 123456789012],
});

const args1 = {
  listRevision: 1,
  option: 1,
  leadConfirmation: 'pode confirmar, pode confirmar',
  phone: '11955550123',
};

export function syntheticReport({ withMismatch = true } = {}) {
  const params1 = { ...args1, session_id: 'sessao-3f2b' };
  if (withMismatch) params1.metadata = { vap_attempt: '3f2b9c1e-1111-4222-8333-944455556666' };
  const args2 = withMismatch ? { day: '1' } : { day: '2026-12-09' };
  const params2 = withMismatch
    ? { day: 1, session_id: 'sessao-3f2b' }
    : { day: '2026-12-09', session_id: 'sessao-3f2b' };
  return {
    session_id: 'sessao-3f2b',
    agent_id: 'agente-temporario-xyz',
    call_id: '',
    call_status: 'user-ended',
    error_message: null,
    duration: 127.68,
    ts: 1796659155.68,
    'call_metrics/call_end_ts': 1796659283.36,
    'call_metrics/utterance_latency': [0.81, 1.2],
    chars_used: 1234,
    call_analysis: { phone_number: 5511955550123, reference: 123456789012 },
    metadata: { vap_attempt: '3f2b9c1e-1111-4222-8333-944455556666', 'Rua das Flores 123': 'x' },
    carrier_call_log: { sid: SID, to: '+5511955550123' },
    recording: { url: 'https://gravacoes.example.com/a.mp3' },
    voip: { from: '+15550001111', to: '+5511955550123' },
    cost_breakdown: [{ type: 'llm', credits: 12.34 }],
    agent_config: {
      name: 'E2V2-TESTE-L2-3f2b9c1e',
      prompt: 'Prompt secreto da Camila',
      session_data_webhook: `https://lab.example.com/session/report?t=${TOKEN}`,
      tools: [
        {
          name: 'vap_request_booking',
          webhook: 'https://lab.example.com/tool/vap_request_booking',
          header: { 'x-vap-attempt-credential': TOKEN },
        },
      ],
    },
    chat: [
      { role: 'assistant', content: 'Olá, aqui é a Camila. Você tem um minutinho?' },
      {
        role: 'user',
        name: 'Roberto Lima',
        content: 'Sou Roberto Lima, e-mail roberto.lima@gasessul.exemplo.com.br',
      },
      { role: 'user', content: '' },
      { role: 'user', content: '...' },
      {
        role: 'assistant',
        content: '',
        tool_calls: [
          {
            id: 'call_a1',
            type: 'function',
            function: { name: 'vap_request_booking', arguments: JSON.stringify(args1) },
          },
          {
            id: 'call_b2',
            type: 'function',
            function: { name: 'custom_tool', arguments: JSON.stringify(args2) },
          },
        ],
      },
      {
        role: 'tool',
        name: 'vap_request_booking',
        tool_call_id: 'call_a1',
        content: '{"status":"PENDING_CONFIRMATION","speech":"Anotei o pedido de Roberto Lima"}',
      },
      { role: 'tool', name: 'custom_tool', tool_call_id: 'call_b2', content: '{"result":"OK"}' },
      { role: 'assistant', content: 'x'.repeat(4001) },
    ],
    function_calls: [
      { name: 'vap_request_booking', params: params1, result: '{}' },
      { name: 'custom_tool', params: params2, result: '{}' },
    ],
  };
}
