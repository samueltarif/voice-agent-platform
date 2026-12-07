/**
 * E2-V2 / B2-0 — QUARENTENA e PROMOÇÃO de fixtures (falha fechada).
 * A fixture nasce em `fixtures/quarentena/` e só é movida para `fixtures/`
 * depois de APROVADA na verificação automática. Reprovação, erro ou exceção ⇒
 * movida para `fixtures/reprovadas/` (com carimbo, sem sobrescrever).
 * Interrupção abrupta ⇒ o arquivo fica na quarentena, que NUNCA é compartilhada;
 * a próxima execução o move para `reprovadas/` antes de começar (`sweepQuarantine`).
 */
import { existsSync, mkdirSync, readdirSync, renameSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';

const parts = (path) => resolve(path).split(sep);

/** Caminho dentro de `.../fixtures/quarentena/`? */
export const isQuarantinePath = (path) => {
  const p = parts(path);
  return p.at(-2) === 'quarentena' && p.at(-3) === 'fixtures' && !p.includes('raw');
};

/** Destino promovido: diretamente em `.../fixtures/`, fora de `raw`. */
export const isPromotedPath = (path) => {
  const p = parts(path);
  return p.at(-2) === 'fixtures' && !p.includes('raw');
};

/** Só o TIPO do erro: mensagens de `JSON.parse` trazem trechos do conteúdo. */
export const errorKind = (error) => (error instanceof Error ? error.name : typeof error);

/** Recusa por pré-condição (mensagem fixa, sem valores: pode ser impressa). */
export class PromotionRefused extends Error {
  name = 'PromotionRefused';
}

const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');

/** Move para `fixtures/reprovadas/` sem sobrescrever; devolve o destino. */
export function reject(fixturePath) {
  const fixturesDir = dirname(dirname(resolve(fixturePath)));
  const rejectedDir = join(fixturesDir, 'reprovadas');
  mkdirSync(rejectedDir, { recursive: true });
  const target = join(rejectedDir, `${stamp()}-${basename(fixturePath)}`);
  renameSync(fixturePath, target);
  return target;
}

/** Sobras de execuções interrompidas: tudo o que estiver na quarentena é reprovado. */
export function sweepQuarantine(quarantineDir) {
  if (!existsSync(quarantineDir)) return [];
  return readdirSync(quarantineDir).map((name) => reject(join(quarantineDir, name)));
}

/**
 * Executa `verify()` (que devolve o veredito) e promove SÓ se `status === 'APROVADA'`.
 * Qualquer outra saída — inclusive exceção — reprova e move para `reprovadas/`.
 */
export function promoteOrReject({ fixturePath, destPath, verify }) {
  if (!isQuarantinePath(fixturePath))
    throw new PromotionRefused('a fixture a conferir deve estar em fixtures/quarentena/');
  if (!isPromotedPath(destPath))
    throw new PromotionRefused('o destino deve ficar diretamente em fixtures/');
  if (existsSync(destPath))
    throw new PromotionRefused('o destino já existe (apague-o conscientemente antes)');
  let verdict;
  try {
    verdict = verify();
  } catch (error) {
    return { status: 'ERRO', movedTo: reject(fixturePath), error: errorKind(error) };
  }
  if (verdict?.status !== 'APROVADA')
    return { status: 'REPROVADA', verdict, movedTo: reject(fixturePath) };
  renameSync(fixturePath, destPath);
  return { status: 'APROVADA', verdict, movedTo: destPath };
}
