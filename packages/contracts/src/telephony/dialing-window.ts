import {
  isValidLocalDate,
  isoWeekdayOf,
  localDateOf,
  localMinuteOf,
  MINUTES_PER_DAY,
} from '../scheduling/zoned-wall-time.js';
import { isValidIanaTimezone } from './date-timezone-boundary.js';

/**
 * B2-3 (AUD-03, D-03) — janela de discagem com falha fechada. A política vem
 * da campanha (ou do padrão da composição); o horário é avaliado no fuso
 * declarado, no instante do claim de envio. Fora da janela é impedimento
 * TEMPORÁRIO: a tentativa não é cancelada e volta a ser elegível na janela.
 * Política ausente, fuso inválido ou janela vazia ⇒ nunca disca.
 */
export interface DialingWindowPolicy {
  readonly timeZone: string;
  /** Minuto local de abertura (inclusive), 0–1439. */
  readonly startMinute: number;
  /** Minuto local de fechamento (exclusive), 1–1440; maior que a abertura. */
  readonly endMinute: number;
  /** Dias ISO permitidos (1 = segunda … 7 = domingo). */
  readonly weekdays: readonly number[];
  /** Datas locais sem discagem (feriados), `AAAA-MM-DD`. */
  readonly blockedDates?: readonly string[];
}

export type DialingWindowDecision =
  { readonly kind: 'OPEN' } | { readonly kind: 'CLOSED' } | { readonly kind: 'INVALID_POLICY' };

const isMinute = (value: number, min: number, max: number) =>
  Number.isInteger(value) && value >= min && value <= max;

export function isValidDialingWindowPolicy(policy: DialingWindowPolicy): boolean {
  if (!isValidIanaTimezone(policy.timeZone)) return false;
  if (!isMinute(policy.startMinute, 0, MINUTES_PER_DAY - 1)) return false;
  if (!isMinute(policy.endMinute, 1, MINUTES_PER_DAY)) return false;
  if (policy.endMinute <= policy.startMinute) return false;
  const days = policy.weekdays;
  if (days.length === 0 || !days.every((day) => isMinute(day, 1, 7))) return false;
  return (policy.blockedDates ?? []).every(isValidLocalDate);
}

export function evaluateDialingWindow(
  policy: DialingWindowPolicy | null,
  now: Date,
): DialingWindowDecision {
  if (!policy || !isValidDialingWindowPolicy(policy)) return { kind: 'INVALID_POLICY' };
  const localDate = localDateOf(now, policy.timeZone);
  if ((policy.blockedDates ?? []).includes(localDate)) return { kind: 'CLOSED' };
  if (!policy.weekdays.includes(isoWeekdayOf(localDate))) return { kind: 'CLOSED' };
  const minute = localMinuteOf(now, policy.timeZone);
  const open = minute >= policy.startMinute && minute < policy.endMinute;
  return open ? { kind: 'OPEN' } : { kind: 'CLOSED' };
}
