import { describe, expect, it } from 'vitest';
import { classifyLeadReply, isSilentUtterance } from './lead-reply-intent.js';

/**
 * Reauditoria 4 da PR #184 — critério ÚNICO de presença de fala. Varre todos os
 * pontos de código Unicode de controle (Cc), formatação (Cf), separadores (Z*),
 * espaços (`\s`) e ignoráveis por padrão (`Default_Ignorable_Code_Point`), mais
 * amostras de uso privado, não atribuídos e "brancos" visuais.
 */
const SILENT_CLASS = /[\p{Cc}\p{Cf}\p{Z}\p{Default_Ignorable_Code_Point}\s]/u;
const EXTRA_SILENT = [
  0x200e, // LEFT-TO-RIGHT MARK (caso da reauditoria)
  0x0085, // NEXT LINE (caso da reauditoria)
  0x2800, // BRAILLE PATTERN BLANK
  0x3164, // HANGUL FILLER (letra ignorável)
  0xffa0, // HALFWIDTH HANGUL FILLER
  0x115f,
  0x1160,
  0x034f, // COMBINING GRAPHEME JOINER
  0xfe0f, // VARIATION SELECTOR-16
  0xe000, // uso privado
  0xf8ff,
  0x0378, // não atribuído
];

function silentCodePoints(): string[] {
  const found: string[] = [];
  for (let cp = 0; cp <= 0x10ffff; cp += 1) {
    if (cp >= 0xd800 && cp <= 0xdfff) continue;
    const ch = String.fromCodePoint(cp);
    if (SILENT_CLASS.test(ch)) found.push(ch);
  }
  return [...found, ...EXTRA_SILENT.map((cp) => String.fromCodePoint(cp))];
}

const hex = (text: string) =>
  [...text]
    .map((ch) => `U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`)
    .join(' ');

describe('single speech-presence criterion (re-audit #184 round 4)', () => {
  const silent = silentCodePoints();

  it('covers the whole Unicode range of controls, formats, spaces and invisibles', () => {
    expect(silent.length).toBeGreaterThan(4000);
  });

  it('every such character — alone, repeated or mixed with spaces — is silence for BOTH criteria', () => {
    const failures: string[] = [];
    for (const ch of silent) {
      for (const text of [ch, ch.repeat(3), ` ${ch}\t\n${ch}\u00a0`]) {
        if (!isSilentUtterance(text) || classifyLeadReply(text).kind !== 'SILENCE') {
          failures.push(hex(text));
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('mixtures of all of them are still silence; any letter or digit is speech', () => {
    const mixture = silent.join('');
    expect(isSilentUtterance(mixture)).toBe(true);
    expect(classifyLeadReply(mixture).kind).toBe('SILENCE');
    for (const speech of ['Não me ligue mais.', 'sim', '9', '‎Não', 'a\u0085', '⠀ok']) {
      expect([speech, isSilentUtterance(speech)]).toEqual([speech, false]);
      expect(classifyLeadReply(speech).kind).not.toBe('SILENCE');
    }
  });

  it('punctuation and symbols alone are silence too (no lexical word)', () => {
    for (const text of ['...', '?!', '—', '♪', '😀']) {
      expect([text, isSilentUtterance(text), classifyLeadReply(text).kind]).toEqual([
        text,
        true,
        'SILENCE',
      ]);
    }
  });
});
