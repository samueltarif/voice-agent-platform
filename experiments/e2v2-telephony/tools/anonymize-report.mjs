/**
 * E2-V2 / B2-0 — gera UMA fixture anonimizada a partir de UM relatório bruto,
 * SÓ no computador do operador (procedimento: `FIXTURES.md`). Sem rede.
 *   node tools/anonymize-report.mjs <runs/<tentativa>/raw/report-1.json> <runs/fixtures/quarentena/L2.json>
 * A saída vai SEMPRE para `fixtures/quarentena/` (nunca compartilhada) e só é
 * promovida por `tools/fixture-check.mjs --promover` depois de APROVADA.
 * Escrita atômica (arquivo `.parcial` renomeado no fim; apagado se falhar).
 * Recusa: saída fora da quarentena, igual à entrada ou já existente.
 * Imprime só contagens e, em erro, o TIPO do erro (nenhum valor).
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createAnonymizer } from '../src/anonymizer.mjs';
import { errorKind, isQuarantinePath } from '../src/fixture-promotion.mjs';
import { samePath } from '../src/local-paths.mjs';

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error(
    'uso: node tools/anonymize-report.mjs <relatorio-bruto.json> <fixtures/quarentena/NOME.json>',
  );
  process.exit(2);
}
const inPath = resolve(input);
const outPath = resolve(output);
if (samePath(inPath, outPath) || !isQuarantinePath(outPath)) {
  console.error(
    'recusado: a saída deve ficar em fixtures/quarentena/, fora de "raw", e ser diferente da entrada',
  );
  process.exit(2);
}
if (existsSync(outPath)) {
  console.error('recusado: já existe uma fixture na quarentena (sobra de execução anterior)');
  process.exit(2);
}
const partial = `${outPath}.parcial`;
try {
  const anonymizer = createAnonymizer();
  const fixture = anonymizer.anonymize(JSON.parse(readFileSync(inPath, 'utf8')));
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(partial, `${JSON.stringify(fixture, null, 2)}\n`, { flag: 'wx' });
  renameSync(partial, outPath);
  console.log(JSON.stringify({ status: 'GERADA_EM_QUARENTENA', substitutos: anonymizer.stats() }));
  console.log('Próximo passo obrigatório: tools/fixture-check.mjs --promover (e revisão manual).');
} catch (error) {
  rmSync(partial, { force: true });
  console.error(JSON.stringify({ status: 'FALHA', tipo: errorKind(error) }));
  process.exit(1);
}
