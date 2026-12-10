import { randomBytes } from 'node:crypto';

/**
 * AUD-01 (DEC-082): configuração do Better Auth com falha fechada em produção.
 *
 * - BUILD (`next build`): nenhum segredo real é necessário nem lido; usa um
 *   segredo aleatório efêmero que nunca serve requisições.
 * - PRODUCTION (runtime com NODE_ENV=production): segredo forte e não
 *   conhecido, DATABASE_URL explícita e BETTER_AUTH_URL com transporte seguro.
 * - DEVELOPMENT (dev e teste): mantém os padrões locais.
 *
 * Mensagens de erro citam só o NOME da variável, nunca o valor.
 */

export const LOCAL_DEV_DATABASE_URL =
  'postgresql://postgres:postgres@localhost:5432/voice_agent_dev';
const LOCAL_DEV_AUTH_URL = 'http://localhost:3000';
const LOCAL_DEV_AUTH_SECRET = 'development-insecure-secret-minimum-32-characters-required!';
const MIN_SECRET_LENGTH = 32;
const MIN_DISTINCT_SECRET_CHARS = 10;

/** Valores de desenvolvimento, documentação e exemplos recusados em produção. */
export const KNOWN_INSECURE_AUTH_SECRETS: readonly string[] = [
  LOCAL_DEV_AUTH_SECRET,
  'better-auth-secret-12345678901234567890',
  'your-secret-key-at-least-32-characters-long',
  'changeme-changeme-changeme-changeme',
];
const INSECURE_SECRET_MARKERS = /insecure|change-?me|example|placeholder|development|secret-key/i;
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export type AuthRuntimePhase = 'BUILD' | 'PRODUCTION' | 'DEVELOPMENT';

export interface AuthRuntimeConfig {
  readonly phase: AuthRuntimePhase;
  readonly secret: string;
  readonly baseURL: string;
  readonly databaseUrl: string;
}

export type AuthRuntimeEnv = Readonly<Record<string, string | undefined>>;

export class InsecureAuthConfigurationError extends Error {
  constructor(
    readonly variable: string,
    reason: string,
  ) {
    super(`Configuração de autenticação insegura em produção: ${variable} ${reason}.`);
    this.name = 'InsecureAuthConfigurationError';
  }
}

export function resolveAuthRuntimePhase(env: AuthRuntimeEnv): AuthRuntimePhase {
  if (env['NEXT_PHASE'] === 'phase-production-build') return 'BUILD';
  return env['NODE_ENV'] === 'production' ? 'PRODUCTION' : 'DEVELOPMENT';
}

function assertProductionSecret(secret: string | undefined): string {
  const name = 'BETTER_AUTH_SECRET';
  if (!secret) throw new InsecureAuthConfigurationError(name, 'não foi definido');
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new InsecureAuthConfigurationError(name, `tem menos de ${MIN_SECRET_LENGTH} caracteres`);
  }
  if (KNOWN_INSECURE_AUTH_SECRETS.includes(secret) || INSECURE_SECRET_MARKERS.test(secret)) {
    throw new InsecureAuthConfigurationError(name, 'usa um valor conhecido de desenvolvimento');
  }
  if (new Set(secret).size < MIN_DISTINCT_SECRET_CHARS) {
    throw new InsecureAuthConfigurationError(name, 'tem entropia insuficiente');
  }
  return secret;
}

function assertProductionDatabaseUrl(value: string | undefined): string {
  const name = 'DATABASE_URL';
  if (!value) throw new InsecureAuthConfigurationError(name, 'não foi definida');
  if (value === LOCAL_DEV_DATABASE_URL) {
    throw new InsecureAuthConfigurationError(name, 'aponta para o banco local de desenvolvimento');
  }
  let protocol: string;
  try {
    protocol = new URL(value).protocol;
  } catch {
    throw new InsecureAuthConfigurationError(name, 'não é uma URL válida');
  }
  if (protocol !== 'postgres:' && protocol !== 'postgresql:') {
    throw new InsecureAuthConfigurationError(name, 'não é uma URL PostgreSQL');
  }
  return value;
}

function assertProductionBaseUrl(value: string | undefined): string {
  const name = 'BETTER_AUTH_URL';
  if (!value) throw new InsecureAuthConfigurationError(name, 'não foi definida');
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new InsecureAuthConfigurationError(name, 'não é uma URL válida');
  }
  if (url.username || url.password) {
    throw new InsecureAuthConfigurationError(name, 'não pode conter credenciais');
  }
  const secure =
    url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname));
  if (!secure) {
    throw new InsecureAuthConfigurationError(name, 'exige HTTPS (HTTP só em loopback)');
  }
  return value;
}

export function resolveAuthRuntimeConfig(env: AuthRuntimeEnv): AuthRuntimeConfig {
  const phase = resolveAuthRuntimePhase(env);
  if (phase === 'PRODUCTION') {
    return {
      phase,
      secret: assertProductionSecret(env['BETTER_AUTH_SECRET']),
      baseURL: assertProductionBaseUrl(env['BETTER_AUTH_URL']),
      databaseUrl: assertProductionDatabaseUrl(env['DATABASE_URL']),
    };
  }
  return {
    phase,
    secret:
      phase === 'BUILD'
        ? randomBytes(48).toString('base64url')
        : env['BETTER_AUTH_SECRET'] || LOCAL_DEV_AUTH_SECRET,
    baseURL: env['BETTER_AUTH_URL'] || LOCAL_DEV_AUTH_URL,
    databaseUrl: env['DATABASE_URL'] || LOCAL_DEV_DATABASE_URL,
  };
}
