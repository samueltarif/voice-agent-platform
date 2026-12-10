/**
 * E2-V2 — limpeza da quarentena: parciais `.parcial` (incompletos) são apagados
 * e qualquer outra sobra (execução interrompida ou falha) vai para
 * `fixtures/reprovadas/` com nome único. Sem rede; imprime só contagens.
 *   node tools/fixture-quarantine-sweep.mjs <runs/fixtures/quarentena>
 */
import { resolve } from 'node:path';
import { PromotionRefused, errorKind, sweepQuarantine } from '../src/fixture-promotion.mjs';
import { lowerSegments } from '../src/local-paths.mjs';

const [dir] = process.argv.slice(2);
const parts = dir ? lowerSegments(dir) : [];
if (parts.at(-1) !== 'quarentena' || parts.at(-2) !== 'fixtures' || parts.includes('raw')) {
  console.error('uso: fixture-quarantine-sweep.mjs <.../fixtures/quarentena>');
  process.exit(2);
}
try {
  const { rejected, partialsRemoved } = sweepQuarantine(resolve(dir));
  console.log(
    JSON.stringify({ movidasParaReprovadas: rejected.length, parciaisApagados: partialsRemoved }),
  );
} catch (error) {
  const motivo = error instanceof PromotionRefused ? error.message : errorKind(error);
  console.error(JSON.stringify({ status: 'RECUSADO', motivo }));
  process.exit(2);
}
