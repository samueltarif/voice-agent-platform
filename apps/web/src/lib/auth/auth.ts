import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import {
  createDatabaseConnection,
  user,
  session,
  account,
  verification,
} from '@voice-agent/database';
import { resolveTrustedOrigins } from './trusted-origins.js';
import { resolveAuthRuntimeConfig } from './auth-runtime-config.js';
import { AUTH_RATE_LIMIT, blockPublicSignUp } from './public-sign-up-policy.js';

// AUD-01: em produção, ausência ou valor inseguro interrompe o carregamento.
const config = resolveAuthRuntimeConfig(process.env);

const { db } = createDatabaseConnection({
  connectionString: config.databaseUrl,
});

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: 'pg',
    schema: {
      user,
      session,
      account,
      verification,
    },
  }),
  emailAndPassword: {
    enabled: true,
  },
  // AUD-07: cadastro público bloqueado; provisionamento só pelo servidor.
  hooks: { before: blockPublicSignUp },
  rateLimit: AUTH_RATE_LIMIT,
  secret: config.secret,
  baseURL: config.baseURL,
  // Fora de produção, aceita a origem loopback real da requisição (porta 3001 etc.);
  // em produção, apenas BETTER_AUTH_URL e TRUSTED_ORIGINS (ver trusted-origins.ts).
  trustedOrigins: (request) =>
    resolveTrustedOrigins({
      requestOrigin: request?.headers.get('origin') ?? null,
      nodeEnv: process.env.NODE_ENV,
      explicitList: process.env.TRUSTED_ORIGINS,
    }),
});
