import { renderReadbackSpeech, renderSlotLabel } from './scheduling-speech.js';

/**
 * E2 simplificada (DEC-077; reauditoria #184 A1) — o aceite só é reconhecido
 * quando a fala do agente imediatamente anterior TERMINA com a pergunta
 * CANÔNICA de confirmação que a própria VAP gera para a oferta
 * (`renderReadbackSpeech` + `renderSlotLabel`: dia, data, hora e fuso), e
 * que a ferramenta `scheduling.find_slots` devolve em `confirmationQuestion`.
 *
 * Não há interpretação de linguagem natural (reauditoria 2): a fala INTEIRA
 * do agente precisa ser a pergunta canônica, opcionalmente precedida de UM
 * prefixo neutro desta lista fechada. A comparação ignora só maiúsculas,
 * acentos, espaços e a pontuação de frase (`. , ! ? ; :`); aspas, sinais
 * (`+`/`-` do fuso), parênteses e qualquer outro texto são preservados —
 * pergunta citada, dentro de outra finalidade ("Isto não autoriza…"), com
 * fuso trocado, paráfrase ou alternativa ⇒ não reconhecido ⇒ revisão humana.
 * (E2-V: `strict` não garante reprodução literal — a consequência é revisão,
 * nunca reserva.)
 */

export const NEUTRAL_READBACK_PREFIXES = [
  'perfeito',
  'otimo',
  'certo',
  'combinado',
  'entendi',
  'tudo bem',
  'muito bem',
] as const;

const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[.,!?;:]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();

export function canonicalReadback(startsAt: string, timeZone: string): string {
  return renderReadbackSpeech(renderSlotLabel(startsAt, timeZone));
}

export function endsWithCanonicalReadback(
  text: string,
  startsAt: string,
  timeZone: string,
): boolean {
  if (!text) return false;
  const spoken = normalize(text);
  const canonical = normalize(canonicalReadback(startsAt, timeZone));
  if (spoken === canonical) return true;
  return NEUTRAL_READBACK_PREFIXES.some((prefix) => spoken === `${prefix} ${canonical}`);
}
