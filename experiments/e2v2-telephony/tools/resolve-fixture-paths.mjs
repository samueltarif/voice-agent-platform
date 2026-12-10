/**
 * E2-V2 — valida os argumentos do procedimento de fixtures e devolve os
 * caminhos ABSOLUTOS contidos em `runs` (usado por `ps/E2V2-Fixtures.ps1`).
 * Recusa: `attemptId` fora do formato UUID, rótulo fora de L1/L2/L3/L5,
 * relatório fora de `report-N.json`, links simbólicos/junctions, bruto fora
 * da tentativa. Imprime só caminhos montados pelo próprio harness.
 *   node tools/resolve-fixture-paths.mjs <runs> <attemptId> <L1|L2|L3|L5> [report-1.json]
 */
import { PathRefused, resolveFixturePaths } from '../src/local-paths.mjs';

const [runsDir, attempt, label, report = 'report-1.json'] = process.argv.slice(2);
try {
  if (!runsDir)
    throw new PathRefused('uso: resolve-fixture-paths.mjs <runs> <attemptId> <rótulo> [report]');
  console.log(JSON.stringify(resolveFixturePaths({ runsDir, attempt, label, report })));
} catch (error) {
  const motivo =
    error instanceof PathRefused ? error.message : error instanceof Error ? error.name : 'erro';
  console.error(JSON.stringify({ status: 'RECUSADO', motivo }));
  process.exit(2);
}
