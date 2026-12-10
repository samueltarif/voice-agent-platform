import { describe, expect, it } from 'vitest';
import { REDACTED, redactLogText, redactLogValue } from './redact-log-context.js';

const SECRETS = {
  jwt: 'eyJhbGciOiJFZERTQSJ9.eyJzdWIiOiJ1c2VyLTEifQ.c2lnbmF0dXJlLWZha2U',
  dsn: 'postgresql://vap_app:S3nh4-Sup3r@db.interno:5432/vap',
  pem: '-----BEGIN PRIVATE KEY-----\nMC4CAQAwBQYDK2VwBCIEIFakeFakeFake\n-----END PRIVATE KEY-----',
};

describe('redação de logs (AGY-06)', () => {
  it('mascara campos sensíveis por chave, em qualquer profundidade', () => {
    const out = redactLogValue({
      requestId: 'req-1',
      headers: { authorization: 'Bearer abc', Cookie: 'a=b', 'x-request-id': 'r' },
      nested: { privateKey: 'k', client_secret: 's', apiKey: 'x', databaseUrl: SECRETS.dsn },
      sessionToken: 't',
    }) as Record<string, Record<string, unknown>>;
    expect(out['requestId']).toBe('req-1');
    expect(out['headers']).toEqual({
      authorization: REDACTED,
      Cookie: REDACTED,
      'x-request-id': 'r',
    });
    expect(Object.values(out['nested']!)).toEqual([REDACTED, REDACTED, REDACTED, REDACTED]);
    expect(out['sessionToken']).toBe(REDACTED);
    const suffixed = redactLogValue({
      'openai-api-key': 'k1',
      twilio_api_key: 'k2',
      'x-elevenlabs-api-key': 'k3',
      apiKeyId: 'id-publico',
    }) as Record<string, unknown>;
    expect(suffixed).toEqual({
      'openai-api-key': REDACTED,
      twilio_api_key: REDACTED,
      'x-elevenlabs-api-key': REDACTED,
      apiKeyId: 'id-publico',
    });
  });

  it('mascara segredos e dados pessoais dentro de textos livres', () => {
    const text = [
      `falha com Bearer ${SECRETS.jwt}`,
      `jwt solto ${SECRETS.jwt}`,
      `conexão ${SECRETS.dsn}`,
      'callback https://h/x?t=abc123&ok=1&signature=zzz',
      'cliente joao.silva@empresa.com.br ligou de +55 11 99999-0000',
      SECRETS.pem,
    ].join(' | ');
    const out = redactLogText(text);
    for (const leaked of ['abc123', 'zzz', 'S3nh4-Sup3r', 'joao.silva', '99999-0000', 'FakeFake']) {
      expect(out).not.toContain(leaked);
    }
    expect(out).not.toContain(SECRETS.jwt);
    expect(out).toContain('ok=1');
    expect(out).toContain('db.interno:5432/vap');
  });

  it('erros viram nome e mensagem redigida, sem pilha', () => {
    const out = redactLogValue(new Error(`connect failed ${SECRETS.dsn}`)) as Record<
      string,
      string
    >;
    expect(out).toEqual({ name: 'Error', message: expect.not.stringContaining('S3nh4') });
    expect(out).not.toHaveProperty('stack');
  });

  it('preserva números, booleanos e identificadores técnicos', () => {
    expect(
      redactLogValue({ status: 500, ok: false, id: '11111111-1111-4111-8111-111111111111' }),
    ).toEqual({ status: 500, ok: false, id: '11111111-1111-4111-8111-111111111111' });
  });
});
