/**
 * E2-V2 / B2-0 — confere uma fixture contra o relatório bruto, LOCALMENTE,
 * pelo código real da VAP (sem alterá-lo). Executar da RAIZ do repositório:
 *   node --experimental-transform-types --no-warnings \
 *     --import ./packages/database/src/test-support/typescript-source-loader.mjs \
 *     experiments/e2v2-telephony/tools/fixture-check.mjs <bruto.json> <fixture.json>
 * Imprime só veredito, caminhos e tipos (nenhum valor). Sai com 1 se reprovar.
 */
import { readFileSync } from 'node:fs';
import { ALLOWED_STRINGS, KNOWN_TOOLS } from '../src/anonymizer.mjs';
import { checkFixture } from '../src/fixture-verdict.mjs';

const [rawFile, fixtureFile] = process.argv.slice(2);
if (!rawFile || !fixtureFile) {
  console.error('uso: fixture-check.mjs <bruto.json> <fixture.json>');
  process.exit(2);
}
const [integrations, contracts] = await Promise.all([
  import('../../../packages/integrations/src/millis/index.ts'),
  import('../../../packages/contracts/src/scheduling/post-call-evaluation.ts'),
]);
const verdict = checkFixture({
  rawText: readFileSync(rawFile, 'utf8'),
  fixtureText: readFileSync(fixtureFile, 'utf8'),
  integrations,
  contracts,
  allowed: ALLOWED_STRINGS,
  knownTools: KNOWN_TOOLS,
});
console.log(JSON.stringify(verdict, null, 2));
process.exitCode = verdict.status === 'APROVADA' ? 0 : 1;
