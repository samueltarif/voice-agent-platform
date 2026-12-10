/**
 * E2-V2 — configuração por variáveis de ambiente do PROCESSO (definidas pelo
 * `ps/E2V2-Env.ps1`, que pede os segredos sem eco e não grava em disco).
 * `secretsOf` devolve os valores a remover de todo registro.
 */

const REQUIRED = [
  'TWILIO_ACCOUNT_SID',
  'TWILIO_AUTH_TOKEN',
  'TWILIO_FROM_NUMBER',
  'E2V2_OPERATOR_PHONE',
  'MILLIS_PRIVATE_KEY',
  'MILLIS_PUBLIC_KEY',
  'E2V2_PUBLIC_BASE_URL',
  'MILLIS_VOICE_PROVIDER',
  'MILLIS_VOICE_ID',
];

export function loadConfig(env = process.env) {
  const missing = REQUIRED.filter((name) => !env[name]);
  const base = env.E2V2_PUBLIC_BASE_URL ? new URL(env.E2V2_PUBLIC_BASE_URL) : null;
  if (base && base.protocol !== 'https:') missing.push('E2V2_PUBLIC_BASE_URL (https)');
  return {
    missing,
    twilio: {
      accountSid: env.TWILIO_ACCOUNT_SID,
      authToken: env.TWILIO_AUTH_TOKEN,
      from: env.TWILIO_FROM_NUMBER,
    },
    operatorPhone: env.E2V2_OPERATOR_PHONE,
    millis: {
      privateKey: env.MILLIS_PRIVATE_KEY,
      publicKey: env.MILLIS_PUBLIC_KEY,
      apiBase: env.MILLIS_API_BASE ?? 'https://api-west.millis.ai',
      wsBase: env.MILLIS_WS_BASE ?? 'wss://api-west.millis.ai:8080',
      voice: { provider: env.MILLIS_VOICE_PROVIDER, voice_id: env.MILLIS_VOICE_ID },
      llmModel: env.MILLIS_LLM_MODEL || null,
    },
    publicBaseUrl: base ? base.toString() : null,
    labControl: env.E2V2_LAB_CONTROL ?? 'http://127.0.0.1:8791',
    runsDir: env.E2V2_RUNS_DIR ?? 'runs',
  };
}

export function secretsOf(config) {
  return [
    config.twilio.accountSid,
    config.twilio.authToken,
    config.millis.privateKey,
    config.millis.publicKey,
    config.operatorPhone,
  ].filter((value) => typeof value === 'string' && value.length >= 8);
}
