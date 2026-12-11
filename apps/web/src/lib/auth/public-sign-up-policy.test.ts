import { describe, expect, it } from 'vitest';
import { AUTH_RATE_LIMIT, isPublicSignUpAttempt } from './public-sign-up-policy.js';

describe('política de cadastro público (AUD-07)', () => {
  it('recusa cadastro vindo de requisição HTTP', () => {
    expect(isPublicSignUpAttempt('/sign-up/email', true)).toBe(true);
    expect(isPublicSignUpAttempt('/sign-up', true)).toBe(true);
  });

  it('normaliza caixa, barras repetidas e barra final', () => {
    for (const path of ['/SIGN-UP/email', '//sign-up//email', '/sign-up/', '/Sign-Up']) {
      expect(isPublicSignUpAttempt(path, true)).toBe(true);
    }
  });

  it('preserva o provisionamento no servidor (sem requisição HTTP)', () => {
    expect(isPublicSignUpAttempt('/sign-up/email', false)).toBe(false);
  });

  it('não afeta login, sessão e saída', () => {
    for (const path of ['/sign-in/email', '/get-session', '/sign-out', '/sign-upgrade']) {
      expect(isPublicSignUpAttempt(path, true)).toBe(false);
    }
  });

  it('limites de autenticação ficam sempre ativos e restritos no login', () => {
    expect(AUTH_RATE_LIMIT.enabled).toBe(true);
    expect(AUTH_RATE_LIMIT.customRules['/sign-in/email'].max).toBeLessThanOrEqual(10);
  });
});
