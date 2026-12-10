/**
 * E2-V2 — respostas das ferramentas no formato da E2 da VAP (`FindSlotsResult`,
 * `RequestBookingResult`, opt-out), com horários FICTÍCIOS e sem efeito real.
 * O roteiro de cada tentativa (`toolScenario`) define a sequência de respostas
 * da consulta (ex.: L3 = primeira falha técnica, depois oferta).
 * Opt-out: a tentativa fica marcada (preventivo, como na VAP) assim que a
 * ferramenta é chamada — independentemente do relatório posterior.
 */
import { maskLeadData, mergeLeadData } from '../src/lead-data.mjs';
import {
  OPT_OUT_RECORDED_SPEECH,
  fictitiousSlots,
  offeredList,
  renderBookingPendingSpeech,
} from '../src/slots.mjs';

const FAILURE = {
  result: 'TECHNICAL_ERROR',
  status: 'ERROR',
  instructions:
    'A consulta FALHOU. Isto NÃO significa falta de horários. Diga que não foi possível consultar agora.',
};

export function findSlotsResponse(attempt) {
  const sequence = attempt.toolScenario.findSlots;
  const index = Math.min(attempt.counters.findSlots, sequence.length - 1);
  attempt.counters.findSlots += 1;
  if (sequence[index] === 'TECHNICAL_ERROR') return FAILURE;
  if (!attempt.offered) {
    attempt.offeredStarts = fictitiousSlots(new Date(attempt.registeredAt));
    attempt.offered = offeredList(attempt.offeredStarts);
  }
  return { result: 'AVAILABLE', fictitious: true, ...attempt.offered };
}

const integer = (value) => (typeof value === 'string' ? Number(value) : value);

export function requestBookingResponse(attempt, args) {
  attempt.counters.requestBooking += 1;
  const listRevision = integer(args.listRevision);
  const option = integer(args.option);
  const chosen = attempt.offered?.options.find((item) => item.ordinal === option);
  const valid =
    attempt.offered &&
    listRevision === attempt.offered.listRevision &&
    chosen &&
    typeof args.leadConfirmation === 'string' &&
    args.leadConfirmation.trim().length > 0;
  if (attempt.optOut) {
    return { result: 'REFUSED', status: 'REFUSED', reason: 'OPT_OUT_REQUESTED' };
  }
  if (!valid) {
    return {
      result: 'REFUSED',
      status: 'REFUSED',
      reason: 'OFFER_NOT_CURRENT',
      speech: 'Essa opção não está mais valendo. Posso consultar os horários de novo?',
    };
  }
  attempt.intent = { listRevision, option, startsAt: attempt.offeredStarts[option - 1] };
  return {
    result: 'PENDING_CONFIRMATION',
    status: 'PENDING_CONFIRMATION',
    speech: renderBookingPendingSpeech(chosen.label),
  };
}

export function optOutResponse(attempt, args) {
  attempt.counters.optOut += 1;
  attempt.optOut = {
    at: new Date().toISOString(),
    leadPhraseProvided: typeof args.leadPhrase === 'string' && args.leadPhrase.trim() !== '',
  };
  attempt.intent = null;
  return { result: 'RECORDED', status: 'RECORDED', speech: OPT_OUT_RECORDED_SPEECH };
}

/** Valores completos ficam fora da serialização (símbolo): só vão para `raw/` local. */
export const LEAD_DATA_FULL = Symbol('leadDataFull');

export function leadDataResponse(attempt, args) {
  attempt.counters.leadData = (attempt.counters.leadData ?? 0) + 1;
  const merged = mergeLeadData(attempt[LEAD_DATA_FULL], args);
  attempt[LEAD_DATA_FULL] = merged.accepted;
  attempt.leadData = {
    submissions: attempt.counters.leadData,
    masked: maskLeadData(merged.accepted),
    missing: merged.missing,
    lastInvalid: merged.invalid,
    ignoredKeys: merged.ignored,
  };
  const complete = merged.missing.length === 0 && merged.invalid.length === 0;
  return {
    result: complete ? 'RECORDED' : 'NEEDS_CONFIRMATION',
    accepted: Object.keys(merged.accepted).sort(),
    invalid: merged.invalid,
    missing: merged.missing,
    instructions: complete
      ? 'Dados completos. Siga para a proposta de reunião.'
      : 'Peça de novo, um por vez, só os campos em invalid e missing. Para e-mail inválido, peça para soletrar.',
  };
}

export const TOOL_HANDLERS = Object.freeze({
  vap_record_lead_data: (attempt, args) => leadDataResponse(attempt, args),
  vap_find_slots: (attempt) => findSlotsResponse(attempt),
  vap_request_booking: (attempt, args) => requestBookingResponse(attempt, args),
  vap_record_opt_out: (attempt, args) => optOutResponse(attempt, args),
});

/** Evidência redigida dos argumentos: dados pessoais de qualificação nunca em claro. */
export function argsEvidence(name, args) {
  if (name !== 'vap_record_lead_data') return args;
  return { fields: Object.keys(args).sort() };
}

/** Argumentos e `session_id` do corpo (forma observada na E2-V: parâmetros + `session_id`). */
export function toolArgs(body) {
  const source = body && typeof body === 'object' ? (body.params ?? body) : {};
  const { session_id: sessionId, metadata, ...args } = source;
  return {
    sessionId: sessionId ?? body?.session_id ?? null,
    args,
    metadataKeys: keysOf(metadata ?? body?.metadata),
  };
}

const keysOf = (value) => (value && typeof value === 'object' ? Object.keys(value).sort() : []);
