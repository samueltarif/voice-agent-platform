/**
 * E2-V2 — servidor PÚBLICO do laboratório (exposto só pelo túnel temporário):
 *   POST /tool/<nome>          ferramentas (credencial da tentativa no cabeçalho)
 *   POST /session/report       relatório pós-chamada (token `t` e/ou cabeçalho)
 *   POST /session/extra-prompt webhook de início de conversa (captura; responde {})
 *   POST /twilio/status        status da Twilio (token `t` + assinatura)
 * Recusa tudo o que não for autenticado, sem executar nada e sem gravar corpo.
 * Não importa nada da VAP, não acessa banco e não tem efeito comercial.
 */
import { createServer } from 'node:http';
import {
  REPORT_CREDENTIAL_HEADER,
  TOOL_CREDENTIAL_HEADER,
  credentialState,
  sameHash,
} from '../src/credentials.mjs';
import { inspectReport } from '../src/report-inspect.mjs';
import { validTwilioSignature } from '../src/twilio-client.mjs';
import {
  REPORT_BODY_LIMIT,
  TOOL_BODY_LIMIT,
  parseJson,
  readBody,
  reply,
  singleQuery,
  sleep,
} from './http.mjs';
import { LEAD_DATA_FULL, TOOL_HANDLERS, argsEvidence, toolArgs } from './tool-responses.mjs';

const REFUSAL_STATUS = {
  UNKNOWN_CREDENTIAL: 401,
  EXPIRED: 401,
  REVOKED: 401,
  SESSION_MISSING: 400,
  SESSION_MISMATCH: 403,
  AMBIGUOUS: 409,
};

async function handleTool(req, res, lab, name) {
  // Só chaves próprias: `/tool/constructor` etc. nunca resolvem um manipulador.
  const handler = Object.hasOwn(TOOL_HANDLERS, name) ? TOOL_HANDLERS[name] : null;
  if (!handler || req.method !== 'POST') return reply(res, 404, { status: 'NOT_FOUND' });
  const parsed = parseJson(await readBody(req, TOOL_BODY_LIMIT));
  const { sessionId, args, metadataKeys } = toolArgs(parsed.value);
  const admission = lab.registry.admitToolCall(req.headers[TOOL_CREDENTIAL_HEADER], sessionId);
  if (admission.outcome !== 'ADMITTED') {
    lab.add(admission.attemptId ?? null, 'rejectedToolCalls', {
      tool: name,
      outcome: admission.outcome,
    });
    lab.log('tool_rejected', {
      tool: name,
      outcome: admission.outcome,
      attempt: admission.attemptId ?? null,
    });
    return reply(res, REFUSAL_STATUS[admission.outcome] ?? 401, {
      result: 'TECHNICAL_ERROR',
      status: 'REFUSED',
    });
  }
  const attempt = lab.registry.attempts.get(admission.attemptId);
  const response = handler(attempt, args);
  if (attempt[LEAD_DATA_FULL]) {
    lab.saveRaw(
      attempt.attemptId,
      'lead-data.json',
      JSON.stringify(attempt[LEAD_DATA_FULL], null, 2),
    );
  }
  lab.add(attempt.attemptId, 'toolCalls', {
    tool: name,
    sessionId,
    args: argsEvidence(name, args),
    metadataKeys,
    bodyJson: parsed.ok,
    response,
  });
  return reply(res, 200, response);
}

/**
 * Autenticação do relatório (e do `extra_prompt_webhook`), falha fechada (AGY-15):
 * credencial expirada ou revogada ⇒ recusa; query e cabeçalho apontando
 * tentativas diferentes, ou um válido e o outro inválido ⇒ `CONFLICT` (recusa).
 */
function reportAuth(req, url, lab) {
  const query = singleQuery(url);
  const header = req.headers[REPORT_CREDENTIAL_HEADER];
  const attempts = [...lab.registry.attempts.values()];
  const byQuery = attempts.find((a) => sameHash(query.t, a.reportHash)) ?? null;
  const byHeader = attempts.find((a) => sameHash(header, a.reportHash)) ?? null;
  const queryAuth = query.t !== undefined ? (byQuery ? 'VALID' : 'INVALID') : 'ABSENT';
  const headerAuth = header !== undefined ? (byHeader ? 'VALID' : 'INVALID') : 'ABSENT';
  const candidate = byQuery ?? byHeader;
  const conflict =
    (byQuery && byHeader && byQuery !== byHeader) ||
    (candidate && (queryAuth === 'INVALID' || headerAuth === 'INVALID'));
  const state = candidate ? credentialState(candidate) : 'UNKNOWN';
  const accepted = Boolean(candidate) && !conflict && state === 'VALID';
  return {
    token: accepted ? (byQuery ? query.t : header) : null,
    attempt: accepted ? candidate : null,
    rejection: accepted ? null : conflict ? 'CONFLICT' : state,
    queryAuth,
    headerAuth,
  };
}

async function handleReport(req, res, lab, url) {
  const auth = reportAuth(req, url, lab);
  if (req.method !== 'POST' || !auth.attempt) {
    lab.log('report_rejected', {
      queryAuth: auth.queryAuth,
      headerAuth: auth.headerAuth,
      rejection: auth.rejection,
    });
    return reply(res, 401, { status: 'UNAUTHORIZED' });
  }
  const raw = await readBody(req, REPORT_BODY_LIMIT);
  const parsed = parseJson(raw);
  const correlation = lab.registry.resolveReport(parsed.value ?? {}, auth.token);
  const bucket = lab.evidenceOf(auth.attempt.attemptId);
  const index = bucket.reports.length;
  const inspection = inspectReport(raw);
  const duplicate = bucket.reports.some((r) => r.inspection.digest === inspection.digest);
  const planned =
    auth.attempt.reportReplies[Math.min(index, auth.attempt.reportReplies.length - 1)];
  lab.saveRaw(auth.attempt.attemptId, `report-${index + 1}.json`, raw);
  lab.add(auth.attempt.attemptId, 'reports', {
    delivery: index + 1,
    queryAuth: auth.queryAuth,
    headerAuth: auth.headerAuth,
    reply: planned,
    duplicate,
    correlation,
    inspection,
  });
  if (planned === 'FAIL_500') return reply(res, 500, { status: 'TEMPORARY_FAILURE' });
  if (planned === 'SLOW') await sleep(lab.slowReplyMs);
  return reply(res, 200, { status: 'RECEIVED' });
}

async function handleExtraPrompt(req, res, lab, url) {
  const auth = reportAuth(req, url, lab);
  if (req.method !== 'POST' || !auth.attempt) return reply(res, 401, { status: 'UNAUTHORIZED' });
  const parsed = parseJson(await readBody(req, TOOL_BODY_LIMIT));
  const value = parsed.value ?? {};
  lab.add(auth.attempt.attemptId, 'extraPrompts', {
    keys: typeof value === 'object' ? Object.keys(value).sort() : [],
    body: value,
  });
  return reply(res, 200, {});
}

async function handleTwilioStatus(req, res, lab, url) {
  const query = singleQuery(url);
  const attempt = [...lab.registry.attempts.values()].find((a) => sameHash(query.t, a.statusHash));
  if (req.method !== 'POST' || !attempt || credentialState(attempt) !== 'VALID') {
    lab.log('status_rejected', { rejection: attempt ? credentialState(attempt) : 'UNKNOWN' });
    return reply(res, 401, { status: 'UNAUTHORIZED' });
  }
  const params = Object.fromEntries(new URLSearchParams(await readBody(req, TOOL_BODY_LIMIT)));
  const signedUrl = new URL(`${url.pathname}${url.search}`, lab.publicBaseUrl).toString();
  const sigCheck = lab.twilioAuthToken
    ? validTwilioSignature(
        lab.twilioAuthToken,
        signedUrl,
        params,
        req.headers['x-twilio-signature'],
      )
      ? 'VALID'
      : 'INVALID'
    : 'NOT_CHECKED';
  const keep = [
    'CallSid',
    'CallStatus',
    'CallDuration',
    'Duration',
    'SequenceNumber',
    'Timestamp',
    'AnsweredBy',
    'SipResponseCode',
  ];
  lab.add(attempt.attemptId, 'twilioEvents', {
    sigCheck,
    callSidMatches: Boolean(attempt.callSid) && params.CallSid === attempt.callSid,
    ...Object.fromEntries(keep.filter((k) => params[k] !== undefined).map((k) => [k, params[k]])),
  });
  return reply(res, sigCheck === 'INVALID' ? 403 : 200, {});
}

export function createLabServer(lab) {
  return createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const route = () => {
      if (url.pathname.startsWith('/tool/'))
        return handleTool(req, res, lab, url.pathname.slice(6));
      if (url.pathname === '/session/report') return handleReport(req, res, lab, url);
      if (url.pathname === '/session/extra-prompt') return handleExtraPrompt(req, res, lab, url);
      if (url.pathname === '/twilio/status') return handleTwilioStatus(req, res, lab, url);
      return reply(res, 404, { status: 'NOT_FOUND' });
    };
    route().catch((error) => reply(res, error.status ?? 500, { status: 'ERROR' }));
  });
}
