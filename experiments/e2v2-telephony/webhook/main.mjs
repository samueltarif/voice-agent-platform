/**
 * E2-V2 — inicia o laboratório: servidor público em 127.0.0.1:8790 (o túnel
 * temporário aponta SÓ para esta porta) e controle local em 127.0.0.1:8791
 * (nunca exposto). Não disca, não cria recursos e não tem custo.
 */
import { loadConfig, secretsOf } from '../src/config.mjs';
import { createControlServer } from './control.mjs';
import { createLabServer } from './lab-server.mjs';
import { createLabState } from './lab-state.mjs';

const HOST = '127.0.0.1';
const PORT = Number(process.env.E2V2_LAB_PORT ?? 8790);
const CONTROL_PORT = Number(process.env.E2V2_LAB_CONTROL_PORT ?? 8791);

const config = loadConfig();
if (!config.publicBaseUrl) throw new Error('defina E2V2_PUBLIC_BASE_URL (URL https do túnel)');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const lab = createLabState({
  runsDir: config.runsDir,
  staticSecrets: secretsOf(config),
  publicBaseUrl: config.publicBaseUrl,
  twilioAuthToken: config.twilio.authToken ?? null,
  slowReplyMs: Number(process.env.E2V2_SLOW_REPLY_MS ?? 35_000),
  logFile: `${config.runsDir}/lab-${stamp}.jsonl`,
});

createLabServer(lab).listen(PORT, HOST);
createControlServer(lab).listen(CONTROL_PORT, HOST);
console.log(
  `Laboratório E2-V2: público http://${HOST}:${PORT} (via túnel) | controle http://${HOST}:${CONTROL_PORT}`,
);
console.log(
  `Assinatura da Twilio: ${config.twilio.authToken ? 'verificada' : 'NÃO verificada (sem token)'}`,
);
console.log(`Registro: ${config.runsDir}/lab-${stamp}.jsonl — Ctrl+C para encerrar.`);
