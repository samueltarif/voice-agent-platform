import { and, eq, sql } from 'drizzle-orm';
import type { DatabaseExecutor } from './database-executor.js';
import {
  telephonyAttemptResources,
  type TelephonyAttemptResourceEntity,
} from '../schema/telephony-attempt-resources.js';

/** B2-3 — acesso à linha de recursos externos da tentativa (chave: tenant + tentativa). */
export interface NativeResourceKey {
  readonly organizationId: string;
  readonly attemptId: string;
}

export type NativeResourceChanges = Partial<
  Omit<TelephonyAttemptResourceEntity, 'organizationId' | 'attemptId' | 'version'>
>;

const byKey = (key: NativeResourceKey) =>
  and(
    eq(telephonyAttemptResources.organizationId, key.organizationId),
    eq(telephonyAttemptResources.attemptId, key.attemptId),
  );

export async function nativeResourceOf(
  executor: DatabaseExecutor,
  key: NativeResourceKey,
  lock = false,
): Promise<TelephonyAttemptResourceEntity | null> {
  const query = executor.select().from(telephonyAttemptResources).where(byKey(key));
  const [row] = lock ? await query.for('update') : await query;
  return row ?? null;
}

export async function updateNativeResource(
  executor: DatabaseExecutor,
  key: NativeResourceKey,
  input: { readonly changes: NativeResourceChanges; readonly now: Date },
): Promise<void> {
  await executor
    .update(telephonyAttemptResources)
    .set({
      ...input.changes,
      updatedAt: input.now,
      version: sql`${telephonyAttemptResources.version} + 1`,
    })
    .where(byKey(key));
}

/** Linhas candidatas de uma varredura (status + atualizadas antes de `before`). */
export function nativeResourcesInStatus(
  executor: DatabaseExecutor,
  input: { readonly statuses: readonly string[]; readonly before: Date; readonly limit: number },
): Promise<TelephonyAttemptResourceEntity[]> {
  const t = telephonyAttemptResources;
  return executor
    .select()
    .from(t)
    .where(
      and(
        sql`${t.status} IN (${sql.join(
          input.statuses.map((s) => sql`${s}`),
          sql`, `,
        )})`,
        sql`${t.updatedAt} <= ${input.before}`,
      ),
    )
    .orderBy(t.updatedAt)
    .limit(input.limit);
}
