import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiLogger } from './api-logger.js';

describe('createApiLogger (AGY-06)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('redige contexto e mensagem antes de escrever, e não deixa o contexto sobrescrever campos fixos', () => {
    const write = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    createApiLogger('teste').error('falhou para cliente@exemplo.com.br', {
      requestId: 'req-1',
      authorization: 'Bearer abcdefghijk',
      errorMessage: 'connect postgresql://u:senha-secreta@db:5432/vap',
      level: 'debug',
    });
    const entry = JSON.parse(String(write.mock.calls[0]![0])) as Record<string, string>;
    expect(entry['level']).toBe('error');
    expect(entry['requestId']).toBe('req-1');
    expect(entry['authorization']).toBe('[REDACTED]');
    expect(entry['message']).not.toContain('cliente@exemplo');
    expect(entry['errorMessage']).not.toContain('senha-secreta');
  });
});
