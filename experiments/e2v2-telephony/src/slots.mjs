/**
 * E2-V2 — horários FICTÍCIOS e falas no MESMO formato da VAP
 * (`packages/contracts/src/scheduling/scheduling-speech.ts` e
 * `post-call-readback.ts`), para que o relatório real possa ser avaliado
 * offline pelo classificador da própria VAP (`tools/analyze-with-vap.mjs`).
 * Cópia deliberada (o harness fica fora do workspace); `test/slots.test.mjs`
 * fixa o formato e `analyze-with-vap` confere contra o código da VAP.
 */

export const TIME_ZONE = 'America/Sao_Paulo';

const PART_OPTIONS = {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZoneName: 'longOffset',
};

function partsOf(instant, timeZone) {
  const parts = new Intl.DateTimeFormat('pt-BR', { ...PART_OPTIONS, timeZone }).formatToParts(
    instant,
  );
  return Object.fromEntries(parts.map((part) => [part.type, part.value]));
}

export function renderSlotLabel(startsAt, timeZone = TIME_ZONE) {
  const instant = new Date(startsAt);
  if (!Number.isFinite(instant.getTime())) throw new RangeError('Invalid slot instant');
  const p = partsOf(instant, timeZone);
  const offset = p.timeZoneName === 'GMT' ? 'GMT+00:00' : p.timeZoneName;
  return `${p.weekday}, ${p.day} de ${p.month} de ${p.year}, às ${p.hour}:${p.minute}, fuso ${timeZone} (${offset})`;
}

export function renderOfferListSpeech(labels) {
  const options = labels.map((label, index) => `opção ${index + 1}: ${label}`).join('; ');
  return `Tenho estes horários disponíveis — ${options}. Qual você prefere?`;
}

export function renderReadbackSpeech(label) {
  return `Só para confirmar: ${label}. Posso marcar a reunião nesse horário?`;
}

export function renderBookingPendingSpeech(label) {
  return `Anotei o seu pedido para ${label}. A confirmação da reunião será enviada depois desta ligação.`;
}

export const OPT_OUT_RECORDED_SPEECH =
  'Tudo bem. Registrei o seu pedido e não vamos mais ligar para você.';

/** Próximos dias úteis às 10:00 e 15:30 (horário de Brasília), a partir de `now` + 2 dias. */
export function fictitiousSlots(now = new Date(), count = 3) {
  const slots = [];
  const day = new Date(now.getTime() + 2 * 86_400_000);
  while (slots.length < count) {
    const weekday = new Date(`${isoDate(day)}T12:00:00-03:00`).getUTCDay();
    if (weekday !== 0 && weekday !== 6) {
      for (const time of ['10:00', '15:30']) {
        if (slots.length < count) slots.push(`${isoDate(day)}T${time}:00-03:00`);
      }
    }
    day.setTime(day.getTime() + 86_400_000);
  }
  return slots;
}

function isoDate(date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(date);
}

/** Lista ofertada (revisão 1) no formato de `FindSlotsResult` da VAP. */
export function offeredList(startsAts, timeZone = TIME_ZONE) {
  const labels = startsAts.map((startsAt) => renderSlotLabel(startsAt, timeZone));
  return {
    status: 'OFFERED',
    listRevision: 1,
    retry: false,
    options: labels.map((label, index) => ({
      ordinal: index + 1,
      label,
      confirmationQuestion: renderReadbackSpeech(label),
    })),
    speech: renderOfferListSpeech(labels),
  };
}
