/**
 * E2-V2 — esperas do executor: fim da ligação (Twilio, leitura sem custo),
 * relatório no laboratório e reserva pela API de histórico da Millis.
 */

const TERMINAL = new Set(['completed', 'busy', 'no-answer', 'failed', 'canceled']);

export async function awaitCallEnd(deps, exp, callSid) {
  const sleep = deps.sleep;
  const limitMs = (exp.ringTimeoutSeconds + exp.timeLimitSeconds + 120) * 1000;
  const started = deps.clock();
  while (deps.clock() - started < limitMs) {
    const call = await deps.twilio.fetchCall(callSid).catch(() => null);
    if (call && TERMINAL.has(call.status)) {
      return {
        status: call.status,
        duration: call.duration ?? null,
        price: call.price ?? null,
        priceUnit: call.price_unit ?? null,
        answeredBy: call.answered_by ?? null,
      };
    }
    await sleep(deps.pollMs ?? 5_000);
  }
  return { status: 'UNKNOWN_AFTER_WAIT' };
}

/**
 * Espera as entregas do relatório. Com resposta planejada de falha (`FAIL_500`
 * ou `SLOW`), espera também a reentrega (C2). Ligação não atendida: espera
 * curta — ausência de relatório também é evidência (C9).
 */
export async function awaitReports(deps, exp, attemptId, call) {
  const wantsRetry = exp.reportReplies[0] !== 'OK';
  const answered = call.status === 'completed';
  const waitMs = (answered ? (wantsRetry ? 420 : 240) : 90) * 1000;
  const wanted = wantsRetry ? 2 : 1;
  const started = deps.clock();
  let deliveries = 0;
  while (deps.clock() - started < waitMs) {
    const summary = await deps.lab.get(attemptId).catch(() => null);
    deliveries = summary?.evidence?.reports?.length ?? 0;
    if (deliveries >= wanted) break;
    await sleep(deps, 5_000);
  }
  return { deliveries, waitedMs: deps.clock() - started, expectedRetry: wantsRetry };
}

const sleep = (deps, ms) => deps.sleep(deps.pollMs ?? ms);

/** Reserva (C1): relatório não chegou ⇒ consulta o histórico da Millis pelo agente temporário. */
export async function fetchReportBackup(deps, attemptId, agentId) {
  const listed = await deps.millis.listCallLogsByAgent(agentId).catch(() => null);
  const histories = Array.isArray(listed?.json?.histories) ? listed.json.histories : [];
  deps.saveRaw?.(attemptId, 'call-logs-by-agent.json', JSON.stringify(listed?.json ?? null));
  const sessionId =
    histories.find((item) => typeof item?.session_id === 'string')?.session_id ?? null;
  if (!sessionId)
    return { status: listed?.status ?? null, histories: histories.length, sessionId: null };
  const detail = await deps.millis.getCallLog(sessionId).catch(() => null);
  deps.saveRaw?.(attemptId, 'call-log.json', JSON.stringify(detail?.json ?? null));
  return { status: detail?.status ?? null, histories: histories.length, sessionFound: true };
}
