import { sql, type InferSelectModel } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { callAttempts } from './call-attempts.js';
import { organizations } from './organizations.js';

/**
 * B2-2 — caixa de entrada DURÁVEL dos relatórios pós-chamada. A entrega só
 * recebe 2xx depois do commit desta linha; o processamento (reconciliação)
 * acontece depois, com lease e retentativa, e sobrevive a reinícios.
 *
 * - `digest`: SHA-256 do corpo bruto recebido — idempotência por
 *   (organização, tentativa, digest); conteúdo diferente = outra linha, e a
 *   reconciliação decide (conflito ⇒ revisão, nunca sobrescrita).
 * - `body`: cópia MINIMIZADA (D-06 item 1: sem `agent_config`, prompts ou
 *   URLs com token); expurgada 30 dias depois da reconciliação final, com
 *   registro em `data_deletion_log`. Digest e metadados permanecem.
 */
export const PROVIDER_REPORT_SOURCES = ['WEBHOOK', 'HISTORY'] as const;
export const PROVIDER_REPORT_INBOX_STATUSES = [
  'PENDING',
  'PROCESSING',
  'PROCESSED',
  'FAILED',
] as const;
export type ProviderReportInboxStatus = (typeof PROVIDER_REPORT_INBOX_STATUSES)[number];

export const providerReportInbox = pgTable(
  'provider_report_inbox',
  {
    id: uuid('id').primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    attemptId: uuid('attempt_id').notNull(),
    source: text('source').notNull(),
    digest: text('digest').notNull(),
    body: jsonb('body'),
    bodyBytes: integer('body_bytes').notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull(),
    status: text('status').notNull().default('PENDING'),
    processingAttempts: integer('processing_attempts').notNull().default(0),
    leaseOwner: text('lease_owner'),
    leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull(),
    resultStatus: text('result_status'),
    resultReasons: text('result_reasons')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    lastError: text('last_error'),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    bodyPurgedAt: timestamp('body_purged_at', { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      columns: [table.attemptId, table.organizationId],
      foreignColumns: [callAttempts.id, callAttempts.organizationId],
      name: 'provider_report_inbox_attempt_org_fk',
    }).onDelete('no action'),
    uniqueIndex('provider_report_inbox_identity_uidx').on(
      table.organizationId,
      table.attemptId,
      table.digest,
    ),
    index('provider_report_inbox_due_idx').on(table.status, table.nextAttemptAt),
    check(
      'provider_report_inbox_status_chk',
      sql`${table.status} IN ('PENDING', 'PROCESSING', 'PROCESSED', 'FAILED')`,
    ),
    check('provider_report_inbox_source_chk', sql`${table.source} IN ('WEBHOOK', 'HISTORY')`),
    check(
      'provider_report_inbox_purge_chk',
      sql`(${table.bodyPurgedAt} IS NULL) = (${table.body} IS NOT NULL)`,
    ),
    check('provider_report_inbox_digest_chk', sql`${table.digest} ~ '^[0-9a-f]{64}$'`),
  ],
);

export type ProviderReportInboxEntity = InferSelectModel<typeof providerReportInbox>;

/**
 * D-06 §3.6 — registro de exclusões (ids e data, SEM conteúdo). Reaplicado
 * depois de qualquer restauração de backup, antes de reabrir o acesso.
 */
export const dataDeletionLog = pgTable(
  'data_deletion_log',
  {
    id: uuid('id').primaryKey(),
    organizationId: uuid('organization_id').notNull(),
    category: text('category').notNull(),
    recordId: text('record_id').notNull(),
    reason: text('reason').notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex('data_deletion_log_record_uidx').on(table.category, table.recordId),
    index('data_deletion_log_org_idx').on(table.organizationId, table.deletedAt),
  ],
);

/**
 * D-06 §3.8 — preservação (disputa, pedido judicial): enquanto ativa, nada da
 * tentativa expira. Criada e liberada só por ação explícita e auditada.
 */
export const retentionHolds = pgTable(
  'retention_holds',
  {
    id: uuid('id').primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    attemptId: uuid('attempt_id').notNull(),
    reason: text('reason').notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    releasedAt: timestamp('released_at', { withTimezone: true }),
    releasedBy: text('released_by'),
  },
  (table) => [
    index('retention_holds_active_idx')
      .on(table.organizationId, table.attemptId)
      .where(sql`${table.releasedAt} IS NULL`),
    check('retention_holds_reason_chk', sql`char_length(${table.reason}) BETWEEN 1 AND 300`),
  ],
);
