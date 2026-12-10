import { describe, expect, it } from 'vitest';
import {
  InsecureAuthConfigurationError,
  KNOWN_INSECURE_AUTH_SECRETS,
  LOCAL_DEV_DATABASE_URL,
  resolveAuthRuntimeConfig,
  resolveAuthRuntimePhase,
} from './auth-runtime-config.js';

const STRONG_SECRET = 'q8Z!fR2#mW9vK4@xT7pL1$nB6sD3hJ5c';
const PROD = {
  NODE_ENV: 'production',
  BETTER_AUTH_SECRET: STRONG_SECRET,
  BETTER_AUTH_URL: 'https://app.vap.example.com.br',
  DATABASE_URL: 'postgresql://vap_app@db.interno:5432/vap',
};

function expectInsecure(env: Record<string, string | undefined>, variable: string): void {
  let caught: unknown;
  try {
    resolveAuthRuntimeConfig(env);
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(InsecureAuthConfigurationError);
  expect((caught as InsecureAuthConfigurationError).variable).toBe(variable);
  for (const value of Object.values(env)) {
    if (value && value.length > 12) expect((caught as Error).message).not.toContain(value);
  }
}

describe('resolveAuthRuntimeConfig (AUD-01)', () => {
  it('separa build, produção e desenvolvimento', () => {
    expect(
      resolveAuthRuntimePhase({ NEXT_PHASE: 'phase-production-build', NODE_ENV: 'production' }),
    ).toBe('BUILD');
    expect(resolveAuthRuntimePhase({ NODE_ENV: 'production' })).toBe('PRODUCTION');
    expect(resolveAuthRuntimePhase({ NODE_ENV: 'test' })).toBe('DEVELOPMENT');
    expect(resolveAuthRuntimePhase({})).toBe('DEVELOPMENT');
  });

  it('aceita configuração de produção completa e segura', () => {
    const config = resolveAuthRuntimeConfig(PROD);
    expect(config).toMatchObject({ phase: 'PRODUCTION', secret: STRONG_SECRET });
    expect(config.baseURL).toBe(PROD.BETTER_AUTH_URL);
  });

  it('build não exige segredo e nunca usa o padrão conhecido', () => {
    const config = resolveAuthRuntimeConfig({
      NEXT_PHASE: 'phase-production-build',
      NODE_ENV: 'production',
    });
    expect(config.phase).toBe('BUILD');
    expect(config.secret.length).toBeGreaterThanOrEqual(32);
    expect(KNOWN_INSECURE_AUTH_SECRETS).not.toContain(config.secret);
  });

  it('desenvolvimento mantém os padrões locais', () => {
    const config = resolveAuthRuntimeConfig({ NODE_ENV: 'development' });
    expect(config.databaseUrl).toBe(LOCAL_DEV_DATABASE_URL);
    expect(config.baseURL).toBe('http://localhost:3000');
  });

  it.each([
    ['ausente', undefined],
    ['curto', 'a1B2c3D4e5'],
    ['padrão de desenvolvimento', KNOWN_INSECURE_AUTH_SECRETS[0]],
    ['marcador de exemplo', 'example-Z9y8X7w6V5u4T3s2R1q0P9o8N7m6'],
    ['baixa entropia', 'abababababababababababababababababab'],
  ])('produção recusa BETTER_AUTH_SECRET %s', (_label, secret) => {
    expectInsecure({ ...PROD, BETTER_AUTH_SECRET: secret }, 'BETTER_AUTH_SECRET');
  });

  it.each([
    ['ausente', undefined],
    ['banco local de desenvolvimento', LOCAL_DEV_DATABASE_URL],
    ['inválida', 'não-é-url'],
    ['outro protocolo', 'mysql://u@h/db'],
  ])('produção recusa DATABASE_URL %s', (_label, url) => {
    expectInsecure({ ...PROD, DATABASE_URL: url }, 'DATABASE_URL');
  });

  it.each([
    ['ausente', undefined],
    ['HTTP público', 'http://app.vap.example.com.br'],
    ['com credenciais', 'https://user:senha@app.vap.example.com.br'],
    ['inválida', 'app.vap'],
  ])('produção recusa BETTER_AUTH_URL %s', (_label, url) => {
    expectInsecure({ ...PROD, BETTER_AUTH_URL: url }, 'BETTER_AUTH_URL');
  });

  it('produção aceita HTTP apenas em loopback', () => {
    expect(
      resolveAuthRuntimeConfig({ ...PROD, BETTER_AUTH_URL: 'http://127.0.0.1:3000' }).baseURL,
    ).toBe('http://127.0.0.1:3000');
  });
});
