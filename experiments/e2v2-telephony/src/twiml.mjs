/**
 * E2-V2 — TwiML da ligação: `<Connect><Stream>` direto para o `twilio_inbound`
 * da Millis (forma usada na E0), com `<Parameter>` para testar se valores
 * customizados chegam à Millis como metadados (lacuna M3). Os parâmetros
 * NUNCA carregam segredo: só a referência da tentativa e o experimento.
 */

const XML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
export const xmlEscape = (value) => String(value).replace(/[&<>"']/g, (ch) => XML_ESCAPES[ch]);

const SAFE_PARAM = /^[A-Za-z0-9_.:-]{1,64}$/;

export function millisStreamUrl({ millisWsBase, publicKey, agentId }) {
  for (const [name, value] of Object.entries({ publicKey, agentId })) {
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) {
      throw new Error(`${name} ausente ou com caracteres inválidos`);
    }
  }
  const url = new URL(`/twilio_inbound/${publicKey}/${agentId}`, millisWsBase);
  if (url.protocol !== 'wss:') throw new Error('o Stream da Millis deve ser wss://');
  return url.toString();
}

export function buildStreamTwiml({ streamUrl, parameters }) {
  const params = Object.entries(parameters).map(([name, value]) => {
    if (!SAFE_PARAM.test(name) || !SAFE_PARAM.test(String(value))) {
      throw new Error(`parâmetro do Stream inválido: ${name}`);
    }
    return `<Parameter name="${xmlEscape(name)}" value="${xmlEscape(value)}"/>`;
  });
  return (
    '<Response><Connect>' +
    `<Stream url="${xmlEscape(streamUrl)}">${params.join('')}</Stream>` +
    '</Connect></Response>'
  );
}
