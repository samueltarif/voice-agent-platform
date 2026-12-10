/**
 * E2-V2 / B2-0 — confere uma fixture contra o relatório bruto, LOCALMENTE,
 * pelo código real da VAP (sem alterá-lo). Executar da RAIZ do repositório:
 *   node --experimental-transform-types --no-warnings \
 *     --import ./packages/database/src/test-support/typescript-source-loader.mjs \
 *     experiments/e2v2-telephony/tools/fixture-check.mjs <bruto.json> <fixtures/quarentena/L2.json> \
 *     [--promover <fixtures/L2.json>]
 * Com `--promover`: APROVADA ⇒ move da quarentena para o destino; REPROVADA ou
 * qualquer erro ⇒ move para `fixtures/reprovadas/`. Imprime só veredito,
 * caminhos com chaves seguras, tipos e contagens (nenhum valor). Sai com 1 se
 * não aprovar.
 */
import { readFileSync } from 'node:fs';
import { ALLOWED_STRINGS, KNOWN_TOOLS } from '../src/anonymizer.mjs';
import { PromotionRefused, errorKind, promoteOrReject } from '../src/fixture-promotion.mjs';
import { checkFixture } from '../src/fixture-verdict.mjs';

const args = process.argv.slice(2);
const promoteAt = args.indexOf('--promover');
const dest = promoteAt >= 0 ? args[promoteAt + 1] : undefined;
const positional =
  promoteAt < 0 ? args : args.filter((_, i) => i !== promoteAt && i !== promoteAt + 1);
const [rawFile, fixtureFile] = positional;
if (!rawFile || !fixtureFile || (promoteAt >= 0 && !dest)) {
  console.error('uso: fixture-check.mjs <bruto.json> <fixture.json> [--promover <destino.json>]');
  process.exit(2);
}

let verify;
try {
  const [integrations, contracts] = await Promise.all([
    import('../../../packages/integrations/src/millis/index.ts'),
    import('../../../packages/contracts/src/scheduling/post-call-evaluation.ts'),
  ]);
  verify = () =>
    checkFixture({
      rawText: readFileSync(rawFile, 'utf8'),
      fixtureText: readFileSync(fixtureFile, 'utf8'),
      integrations,
      contracts,
      allowed: ALLOWED_STRINGS,
      knownTools: KNOWN_TOOLS,
    });
} catch (error) {
  verify = () => {
    throw error;
  };
}

if (dest) {
  try {
    const result = promoteOrReject({ fixturePath: fixtureFile, destPath: dest, verify });
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.status === 'APROVADA' ? 0 : 1;
  } catch (error) {
    const motivo = error instanceof PromotionRefused ? error.message : errorKind(error);
    console.error(JSON.stringify({ status: 'RECUSADO', motivo }));
    process.exitCode = 2;
  }
} else {
  try {
    const verdict = verify();
    console.log(JSON.stringify(verdict, null, 2));
    process.exitCode = verdict.status === 'APROVADA' ? 0 : 1;
  } catch (error) {
    console.error(JSON.stringify({ status: 'ERRO', tipo: errorKind(error) }));
    process.exitCode = 1;
  }
}
