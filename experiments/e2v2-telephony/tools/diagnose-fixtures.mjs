/**
 * B2-0 — diagnóstico ESTRUTURAL das fixtures da revisão 4 (L1, L2, L3, L5),
 * OFFLINE e SOMENTE LEITURA, no computador do operador. Executar da RAIZ do
 * repositório (precisa de `pnpm install`):
 *
 *   node --experimental-transform-types --no-warnings \
 *     --import ./packages/database/src/test-support/typescript-source-loader.mjs \
 *     experiments/e2v2-telephony/tools/diagnose-fixtures.mjs [pasta-runs]
 *
 * - Lê só `<runs>/fixtures/{L1,L2,L3,L5}.json` (nunca `raw`, `quarentena` ou
 *   `reprovadas`); recusa links simbólicos/junctions e caminhos fora de `runs`.
 * - Não escreve nada; confere o hash de cada arquivo antes e depois.
 * - Sem rede. A saída passa por `assertSafeOutput` (só estrutura).
 * Imprime JSON; código 0 = diagnóstico gerado, 2 = recusa ou erro.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOOL_NAMES } from '../src/agent-spec.mjs';
import { assertSafeOutput, diagnoseFixture } from '../src/fixture-diagnosis.mjs';
import {
  assertNoLinksBetween,
  FIXTURE_LABELS,
  isInside,
  PathRefused,
  realExisting,
} from '../src/local-paths.mjs';

const HERE = fileURLToPath(new URL('..', import.meta.url));
const digest = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

async function loadAdapter() {
  const integrations = await import('../../../packages/integrations/src/millis/index.ts');
  const toolNames = new Map(Object.entries(TOOL_NAMES));
  return (raw) =>
    integrations.adaptMillisSessionReport(
      { provider: 'millis', headers: {}, rawBody: raw, receivedAt: new Date(0) },
      { toolNames },
    );
}

function fixturePaths(runsArg) {
  const runs = realExisting(resolve(runsArg ?? join(HERE, 'runs')), 'pasta runs');
  const fixtures = join(runs, 'fixtures');
  const realFixtures = realExisting(fixtures, 'pasta fixtures');
  if (!isInside(realFixtures, runs)) throw new PathRefused('fixtures fora de runs');
  return [...FIXTURE_LABELS].map((label) => ({ label, path: join(realFixtures, `${label}.json`) }));
}

function diagnoseOne({ label, path }, adapt, runsRoot) {
  if (!existsSync(path)) return { caso: label, json: 'AUSENTE' };
  assertNoLinksBetween(runsRoot, path);
  const real = realExisting(path, `fixture ${label}`);
  const before = digest(real);
  const output = diagnoseFixture({ label, raw: readFileSync(real, 'utf8'), adapt });
  const unchanged = digest(real) === before;
  if (!unchanged) throw new PathRefused(`fixture ${label} mudou durante a leitura`);
  return { ...output, arquivoInalterado: true };
}

async function main() {
  try {
    const paths = fixturePaths(process.argv[2]);
    const runsRoot = resolve(paths[0].path, '..', '..');
    const adapt = await loadAdapter();
    const casos = paths.map((item) => diagnoseOne(item, adapt, runsRoot));
    console.log(JSON.stringify(assertSafeOutput({ casos }), null, 2));
  } catch (error) {
    // Nunca imprime caminhos nem conteúdo: só o tipo da recusa.
    const reason = error instanceof PathRefused ? 'RECUSA_DE_CAMINHO' : 'ERRO_NO_DIAGNOSTICO';
    const kind =
      error instanceof Error && /^[A-Za-z]{1,40}$/.test(error.name) ? error.name : 'Error';
    console.error(JSON.stringify({ motivo: reason, tipo: kind }));
    process.exitCode = 2;
  }
}

await main();
