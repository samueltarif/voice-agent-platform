/**
 * E2-V2 — portão de armamento. Sem ele, nada cria recurso nem disca.
 * Armar exige, juntos:
 * 1. `E2V2_ARMED=SIM` no ambiente do processo;
 * 2. a frase de confirmação digitada pelo operador, com o experimento;
 * 3. destino igual ao ÚNICO número autorizado (`E2V2_OPERATOR_PHONE`);
 * 4. orçamento `ALLOWED` (`budget.canStart`).
 * O recibo `{ kind: 'ARMED' }` é exigido pelos clientes da Twilio e da Millis.
 */

export const confirmationPhrase = (experimentId) => `AUTORIZO ${experimentId} E2V2`;

const E164 = /^\+[1-9]\d{7,14}$/;

export function maskPhone(phone) {
  const text = String(phone ?? '');
  return text.length > 6
    ? `${text.slice(0, 3)}${'*'.repeat(text.length - 7)}${text.slice(-4)}`
    : '***';
}

export function assertArmed({ env, typedPhrase, experimentId, destination, budgetDecision }) {
  const problems = [];
  if (env.E2V2_ARMED !== 'SIM') problems.push('E2V2_ARMED diferente de SIM');
  if (typedPhrase !== confirmationPhrase(experimentId)) problems.push('frase de confirmação');
  if (!E164.test(env.E2V2_OPERATOR_PHONE ?? '')) problems.push('E2V2_OPERATOR_PHONE inválido');
  if (destination !== env.E2V2_OPERATOR_PHONE) problems.push('destino diferente do autorizado');
  if (budgetDecision !== 'ALLOWED') problems.push(`orçamento: ${budgetDecision}`);
  if (problems.length > 0) {
    return { kind: 'REFUSED', problems };
  }
  return { kind: 'ARMED', experimentId, destination: maskPhone(destination) };
}
