/**
 * E2-V2 — análise OFFLINE de um relatório real pelo código da PRÓPRIA VAP
 * (adaptador Millis da #184 + avaliação pós-chamada), sem alterá-lo.
 * Executar a partir da RAIZ do repositório (precisa de `pnpm install`):
 *   node --experimental-transform-types --no-warnings \
 *     --import ./packages/database/src/test-support/typescript-source-loader.mjs \
 *     experiments/e2v2-telephony/tools/analyze-with-vap.mjs <relatorio.json> [summary.json]
 * Saída (sem falas nem segredos): integridade e ordem da VAP, motivos,
 * avaliação de aceite e opt-out, integridade conservadora pela regra de
 * profundidade da E4 e a verificação de que um opt-out explícito comprovado
 * é preservado mesmo com histórico incompleto.
 */
import { readFileSync } from 'node:fs';
import { analyzeWithVap } from '../src/vap-analysis.mjs';

const [reportFile, summaryFile] = process.argv.slice(2);
if (!reportFile) throw new Error('informe o arquivo do relatório bruto');
const raw = readFileSync(reportFile, 'utf8');
const summary = summaryFile ? JSON.parse(readFileSync(summaryFile, 'utf8')) : null;
const [integrations, contracts] = await Promise.all([
  import('../../../packages/integrations/src/millis/index.ts'),
  import('../../../packages/contracts/src/scheduling/post-call-evaluation.ts'),
]);
const result = analyzeWithVap({ raw, summary, integrations, contracts, receivedAt: new Date() });
console.log(JSON.stringify(result, null, 2));
