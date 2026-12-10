/**
 * E2-V2 / B2-0 — QUARENTENA e PROMOÇÃO de fixtures (falha fechada).
 * A fixture nasce em `fixtures/quarentena/` e só é movida para `fixtures/`
 * depois de APROVADA na verificação automática. Reprovação, erro ou exceção ⇒
 * movida para `fixtures/reprovadas/`. Interrupção abrupta ⇒ o arquivo fica na
 * quarentena, que NUNCA é compartilhada; a próxima execução o move para
 * `reprovadas/` (e apaga parciais `.parcial`) antes de começar (`sweepQuarantine`).
 *
 * Revisão de 10/12/2026 (AGY-15):
 * - marcadores de pasta comparados sem caixa (`RAW` = `raw` no Windows);
 * - contenção real: promoção só para a MESMA pasta `fixtures` da quarentena,
 *   pelo caminho real, sem links simbólicos/junctions;
 * - mover = cópia EXCLUSIVA (`COPYFILE_EXCL`) + remoção da origem: nunca
 *   sobrescreve (o `rename` sobrescreve o destino no Windows e no POSIX);
 * - nomes em `reprovadas/` únicos (carimbo + sufixo aleatório; nova tentativa
 *   se existir);
 * - integridade: o hash da fixture verificada precisa ser o mesmo do arquivo
 *   promovido; se mudou durante a verificação, reprova.
 */
import { createHash, randomBytes } from 'node:crypto';
import {
  constants,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  unlinkSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { assertNoLinksBetween, lowerSegments, realExisting, samePath } from './local-paths.mjs';

/** Caminho dentro de `.../fixtures/quarentena/` (sem caixa), fora de qualquer `raw`? */
export const isQuarantinePath = (path) => {
  const p = lowerSegments(path);
  return p.at(-2) === 'quarentena' && p.at(-3) === 'fixtures' && !p.includes('raw');
};

/** Destino promovido: diretamente em `.../fixtures/` (sem caixa), fora de qualquer `raw`. */
export const isPromotedPath = (path) => {
  const p = lowerSegments(path);
  return p.at(-2) === 'fixtures' && !p.includes('raw');
};

/** Recusa por pré-condição (mensagem fixa, sem valores: pode ser impressa). */
export class PromotionRefused extends Error {
  name = 'PromotionRefused';
}

/** Só o TIPO do erro: mensagens de `JSON.parse` trazem trechos do conteúdo. */
export const errorKind = (error) => (error instanceof Error ? error.name : typeof error);

const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');
const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

/** Move sem jamais sobrescrever: cópia exclusiva + remoção da origem. */
function moveExclusive(from, to) {
  copyFileSync(from, to, constants.COPYFILE_EXCL);
  unlinkSync(from);
}

/** Move para `fixtures/reprovadas/` com nome único; devolve o destino. */
export function reject(fixturePath) {
  const fixturesDir = dirname(dirname(resolve(fixturePath)));
  const rejectedDir = join(fixturesDir, 'reprovadas');
  mkdirSync(rejectedDir, { recursive: true });
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const unique = `${stamp()}-${randomBytes(4).toString('hex')}-${basename(fixturePath)}`;
    try {
      const target = join(rejectedDir, unique);
      moveExclusive(fixturePath, target);
      return target;
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
    }
  }
  throw new PromotionRefused('não foi possível gerar nome único em reprovadas/');
}

/**
 * Sobras de execuções interrompidas: parciais `.parcial` (incompletos) são
 * APAGADOS; qualquer outro arquivo da quarentena é reprovado. Links simbólicos
 * e pastas na quarentena não são seguidos: a varredura é recusada.
 */
export function sweepQuarantine(quarantineDir) {
  if (!existsSync(quarantineDir)) return { rejected: [], partialsRemoved: 0 };
  if (lstatSync(quarantineDir).isSymbolicLink())
    throw new PromotionRefused('a quarentena é link simbólico/junction');
  const rejected = [];
  let partialsRemoved = 0;
  for (const name of readdirSync(quarantineDir)) {
    const file = join(quarantineDir, name);
    const stat = lstatSync(file);
    if (stat.isSymbolicLink() || !stat.isFile())
      throw new PromotionRefused('item inesperado na quarentena (link ou pasta)');
    if (name.endsWith('.parcial')) {
      rmSync(file, { force: true });
      partialsRemoved += 1;
    } else rejected.push(reject(file));
  }
  return { rejected, partialsRemoved };
}

function assertPromotionTargets(fixturePath, destPath) {
  if (!isQuarantinePath(fixturePath))
    throw new PromotionRefused('a fixture a conferir deve estar em fixtures/quarentena/');
  if (!isPromotedPath(destPath))
    throw new PromotionRefused('o destino deve ficar diretamente em fixtures/');
  const realFixture = realExisting(fixturePath, 'fixture em quarentena');
  const fixturesDir = dirname(dirname(realFixture));
  if (!samePath(realExisting(dirname(destPath), 'pasta de destino'), fixturesDir))
    throw new PromotionRefused('o destino deve ficar na mesma pasta fixtures da quarentena');
  assertNoLinksBetween(fixturesDir, realFixture);
  if (existsSync(destPath))
    throw new PromotionRefused('o destino já existe (apague-o conscientemente antes)');
}

/**
 * Executa `verify()` (que devolve o veredito) e promove SÓ se `status === 'APROVADA'`
 * e o arquivo não mudou durante a verificação. Qualquer outra saída — inclusive
 * exceção — reprova e move para `reprovadas/`.
 */
export function promoteOrReject({ fixturePath, destPath, verify }) {
  assertPromotionTargets(fixturePath, destPath);
  const before = sha256(fixturePath);
  let verdict;
  try {
    verdict = verify();
  } catch (error) {
    return { status: 'ERRO', movedTo: reject(fixturePath), error: errorKind(error) };
  }
  if (verdict?.status !== 'APROVADA')
    return { status: 'REPROVADA', verdict, movedTo: reject(fixturePath) };
  if (sha256(fixturePath) !== before) {
    return {
      status: 'REPROVADA',
      verdict: { status: 'ALTERADA_DURANTE_VERIFICACAO' },
      movedTo: reject(fixturePath),
    };
  }
  try {
    moveExclusive(fixturePath, destPath);
  } catch (error) {
    if (error?.code === 'EEXIST')
      throw new PromotionRefused('o destino passou a existir durante a verificação');
    throw error;
  }
  if (sha256(destPath) !== before) {
    rmSync(destPath, { force: true });
    return { status: 'ERRO', error: 'INTEGRIDADE' };
  }
  return { status: 'APROVADA', verdict, movedTo: destPath };
}
