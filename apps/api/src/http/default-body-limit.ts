import type { MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { getRequestId } from './request-id.js';

/**
 * AGY-08 (DEC-082): teto de corpo para TODA rota `/v1/*` com corpo, aplicado
 * depois da autenticação (registrada antes em `createApp`) e antes de qualquer
 * leitura ou validação. Rotas com teto próprio e maior (envio de arquivo e
 * importação CSV) mantêm o delas.
 */
export const DEFAULT_API_BODY_MAX_BYTES = 256 * 1024;
/** Ingestão de texto: `rawText` até 200 000 caracteres (UTF-8 e escapes JSON). */
export const KNOWLEDGE_INGEST_API_MAX_BODY_BYTES = 1024 * 1024 + 64 * 1024;

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const OWN_LIMIT_PATHS = [
  /^\/v1\/knowledge\/extractions\/?$/,
  /^\/v1\/contact-lists\/[^/]+\/imports\/?$/,
];

/** Ingestão (POST) e edição (PATCH) aceitam `rawText` de até 200 000 caracteres. */
function isKnowledgeTextWrite(method: string, path: string): boolean {
  if (method === 'POST') return /^\/v1\/knowledge\/documents\/?$/.test(path);
  return method === 'PATCH' && /^\/v1\/knowledge\/documents\/[^/]+\/?$/.test(path);
}

export function resolveApiBodyLimit(method: string, path: string): number | null {
  if (SAFE_METHODS.has(method.toUpperCase())) return null;
  if (OWN_LIMIT_PATHS.some((pattern) => pattern.test(path))) return null;
  return isKnowledgeTextWrite(method.toUpperCase(), path)
    ? KNOWLEDGE_INGEST_API_MAX_BODY_BYTES
    : DEFAULT_API_BODY_MAX_BYTES;
}

const limiters = new Map<number, MiddlewareHandler>();

function limiterFor(maxSize: number): MiddlewareHandler {
  let limiter = limiters.get(maxSize);
  if (!limiter) {
    limiter = bodyLimit({
      maxSize,
      onError: (c) =>
        c.json(
          {
            error: {
              code: 'PAYLOAD_TOO_LARGE',
              message: 'Request body too large',
              requestId: getRequestId(c),
            },
          },
          413,
        ),
    });
    limiters.set(maxSize, limiter);
  }
  return limiter;
}

export function defaultBodyLimit(): MiddlewareHandler {
  return async (c, next) => {
    const maxSize = resolveApiBodyLimit(c.req.method, c.req.path);
    if (maxSize === null) return next();
    return limiterFor(maxSize)(c, next);
  };
}
