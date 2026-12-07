/**
 * E2-V2 / B2-0 — move para `fixtures/reprovadas/` tudo o que ficou na
 * quarentena (sobra de execução interrompida ou de falha). Sem rede; imprime
 * só a quantidade movida.
 *   node tools/fixture-quarantine-sweep.mjs <runs/fixtures/quarentena>
 */
import { resolve, sep } from 'node:path';
import { sweepQuarantine } from '../src/fixture-promotion.mjs';

const [dir] = process.argv.slice(2);
const parts = dir ? resolve(dir).split(sep) : [];
if (parts.at(-1) !== 'quarentena' || parts.at(-2) !== 'fixtures') {
  console.error('uso: fixture-quarantine-sweep.mjs <.../fixtures/quarentena>');
  process.exit(2);
}
console.log(JSON.stringify({ movidasParaReprovadas: sweepQuarantine(resolve(dir)).length }));
