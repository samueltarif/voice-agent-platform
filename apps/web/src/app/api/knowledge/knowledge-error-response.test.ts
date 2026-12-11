import { describe, expect, it } from 'vitest';
import { mapKnowledgeBffError } from './knowledge-error-response.js';

const apiError = (status: number, code?: string, message = 'detalhe interno: pool exhausted') =>
  Object.assign(new Error('x'), { status, data: code ? { error: { code, message } } : undefined });

describe('mapKnowledgeBffError — 5xx (ressalva da revisão da #188)', () => {
  it.each([500, 502, 503, 504])(
    '%i preserva o status e nunca repassa mensagem interna',
    async (status) => {
      const res = mapKnowledgeBffError(apiError(status, 'UPSTREAM_TIMEOUT'), 'Falha genérica.');
      expect(res.status).toBe(status);
      expect(await res.json()).toEqual({ error: 'Falha genérica.', code: 'INTERNAL_SERVER_ERROR' });
    },
  );

  it('4xx continua com código e mensagem de domínio', async () => {
    const res = mapKnowledgeBffError(apiError(409, 'CONFLICT', 'Documento alterado.'), 'Falha.');
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'CONFLICT' });
  });
});
