/**
 * E2-V2 — PLANO (simulação seca, sem rede): mostra, com segredos redigidos,
 * o agente temporário, o TwiML e a decisão do orçamento de um experimento.
 * Uso: node tools/plan.mjs L1
 */
import { buildAgentCreateBody } from '../src/agent-spec.mjs';
import { canStart, loadLedger, worstCaseUsd } from '../src/budget.mjs';
import { loadConfig, secretsOf } from '../src/config.mjs';
import { issueAttemptSecrets } from '../src/credentials.mjs';
import { experiment } from '../src/experiments.mjs';
import { maskPhone } from '../src/guard.mjs';
import { redact } from '../src/redaction.mjs';
import { buildStreamTwiml, millisStreamUrl } from '../src/twiml.mjs';

const exp = experiment(process.argv[2] ?? 'L1');
const config = loadConfig();
const placeholder = (value, fallback) => value ?? fallback;
const secrets = issueAttemptSecrets({ ttlSeconds: exp.timeLimitSeconds + 900 });
const attemptId = '00000000-0000-4000-8000-000000000000';
const ctx = {
  attemptId,
  baseUrl: placeholder(config.publicBaseUrl, 'https://tunel-exemplo.trycloudflare.com/'),
  secrets: secrets.plain,
  voice: config.millis.voice.provider
    ? config.millis.voice
    : { provider: 'elevenlabs', voice_id: 'VOZ' },
  llmModel: config.millis.llmModel,
};
const body = buildAgentCreateBody(exp, ctx);
const twiml = buildStreamTwiml({
  streamUrl: millisStreamUrl({
    millisWsBase: config.millis.wsBase,
    publicKey: placeholder(config.millis.publicKey, 'CHAVEPUBLICA'),
    agentId: 'AGENTE',
  }),
  parameters: { vap_attempt: attemptId, vap_experiment: exp.id },
});
const ledger = loadLedger(`${config.runsDir}/budget-ledger.json`);
const scrub = [...secretsOf(config), ...Object.values(secrets.plain)];
const out = {
  experiment: {
    id: exp.id,
    title: exp.title,
    capabilities: exp.capabilities,
    expectedEnd: exp.expectedEnd,
  },
  limits: {
    ringTimeout: exp.ringTimeoutSeconds,
    timeLimit: exp.timeLimitSeconds,
    reserveUsd: exp.reserveUsd,
    worstCaseUsd: worstCaseUsd(exp),
  },
  destination: config.operatorPhone
    ? maskPhone(config.operatorPhone)
    : 'E2V2_OPERATOR_PHONE não definido',
  missingConfig: config.missing,
  budget: canStart(ledger, exp, { justification: process.env.E2V2_JUSTIFICATION ?? '' }),
  agentCreateBody: body,
  twiml,
};
console.log(JSON.stringify(redact(out, scrub), null, 2));
