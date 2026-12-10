/**
 * E2-V2 — controle LOCAL do laboratório (só 127.0.0.1; nunca exposto):
 *   POST  /attempts              registra a tentativa (hashes + segredos p/ redação)
 *   PATCH /attempts/<id>         informa agentId e callSid
 *   POST  /attempts/<id>/revoke  revoga as credenciais da tentativa
 *   GET   /attempts/<id>         evidência redigida da tentativa
 *   GET   /health
 */
import { createServer } from 'node:http';
import { isAttemptId } from '../src/local-paths.mjs';
import { TOOL_BODY_LIMIT, parseJson, readBody, reply } from './http.mjs';

const REQUIRED = ['attemptId', 'experimentId', 'toolHash', 'reportHash', 'statusHash', 'expiresAt'];

async function route(req, res, lab, url) {
  if (url.pathname === '/health') return reply(res, 200, { status: 'OK' });
  const match = /^\/attempts(?:\/([^/]+))?(\/revoke)?$/.exec(url.pathname);
  if (!match || (match[1] !== undefined && !isAttemptId(match[1])))
    return reply(res, 404, { status: 'NOT_FOUND' });
  const [, id, revoke] = match;
  if (!id && req.method === 'POST') {
    const body = parseJson(await readBody(req, TOOL_BODY_LIMIT)).value ?? {};
    const missing = REQUIRED.filter((key) => typeof body[key] !== 'string' || !body[key]);
    if (missing.length > 0) return reply(res, 400, { status: 'INVALID', missing });
    if (!isAttemptId(body.attemptId))
      return reply(res, 400, { status: 'INVALID', invalid: ['attemptId'] });
    lab.register(body);
    return reply(res, 201, { status: 'REGISTERED', attemptId: body.attemptId });
  }
  if (id && revoke && req.method === 'POST') {
    const attempt = lab.registry.revoke(id);
    if (attempt) lab.persist(id);
    return reply(res, attempt ? 200 : 404, { status: attempt ? 'REVOKED' : 'NOT_FOUND' });
  }
  if (id && req.method === 'PATCH') {
    const body = parseJson(await readBody(req, TOOL_BODY_LIMIT)).value ?? {};
    const attempt = lab.registry.update(id, body);
    if (attempt) lab.persist(id);
    return reply(res, attempt ? 200 : 404, { status: attempt ? 'UPDATED' : 'NOT_FOUND' });
  }
  if (id && req.method === 'GET') {
    const summary = lab.summary(id);
    return reply(res, summary ? 200 : 404, summary ?? { status: 'NOT_FOUND' });
  }
  return reply(res, 405, { status: 'METHOD_NOT_ALLOWED' });
}

export function createControlServer(lab) {
  return createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    route(req, res, lab, url).catch(() => reply(res, 500, { status: 'ERROR' }));
  });
}
