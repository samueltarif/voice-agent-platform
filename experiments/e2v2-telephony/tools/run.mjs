/**
 * E2-V2 — EXECUTA uma ligação supervisionada (GERA CUSTO). Só com:
 * `E2V2_ARMED=SIM`, laboratório e túnel ativos, orçamento ALLOWED e a frase
 * de confirmação digitada. Uso: node tools/run.mjs L1
 * Contingência: $env:E2V2_JUSTIFICATION = "<capacidade inconclusiva e motivo>"
 */
import { assertAttemptId } from '../src/local-paths.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { loadConfig, secretsOf } from '../src/config.mjs';
import { confirmationPhrase, maskPhone } from '../src/guard.mjs';
import { experiment } from '../src/experiments.mjs';
import { createLabClient } from '../src/lab-client.mjs';
import { createMillisClient } from '../src/millis-client.mjs';
import { runExperiment } from '../src/orchestrator.mjs';
import { redact } from '../src/redaction.mjs';
import { createTwilioClient } from '../src/twilio-client.mjs';

const exp = experiment(process.argv[2] ?? '');
const config = loadConfig();
if (config.missing.length > 0)
  throw new Error(`configuração ausente: ${config.missing.join(', ')}`);
const lab = createLabClient(config.labControl);
await lab.health();

const rl = createInterface({ input: process.stdin, output: process.stdout });
console.log(
  `${exp.id} — ${exp.title}\nDestino: ${maskPhone(config.operatorPhone)} | TimeLimit ${exp.timeLimitSeconds}s`,
);
const typedPhrase = (
  await rl.question(`Digite exatamente "${confirmationPhrase(exp.id)}" para discar: `)
).trim();
rl.close();

const scrub = secretsOf(config);
const runDir = (id) => join(config.runsDir, assertAttemptId(id));
const result = await runExperiment(
  {
    config,
    env: process.env,
    typedPhrase,
    justification: process.env.E2V2_JUSTIFICATION ?? '',
    ledgerFile: join(config.runsDir, 'budget-ledger.json'),
    lab,
    twilio: createTwilioClient(config.twilio),
    millis: createMillisClient(config.millis),
    clock: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    saveRaw: (id, name, text) => {
      mkdirSync(join(runDir(id), 'raw'), { recursive: true });
      writeFileSync(join(runDir(id), 'raw', name), text);
    },
    writeRun: (id, run) => {
      mkdirSync(runDir(id), { recursive: true });
      writeFileSync(
        join(runDir(id), 'run.json'),
        `${JSON.stringify(redact(run, scrub), null, 2)}\n`,
      );
    },
  },
  exp,
);
console.log(JSON.stringify(redact(result, scrub), null, 2));
if (result.status === 'COMPLETED') {
  console.log(
    '\nREGISTRE O CUSTO antes da próxima ligação: node tools/budget.mjs record <tentativa> <twilioUSD> <millisUSD>',
  );
}
