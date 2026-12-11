import { sql, type InferSelectModel } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { callAttempts } from './call-attempts.js';
import { organizations } from './organizations.js';

/**
 * B2-3 — recursos EXTERNOS de uma tentativa da telefonia nativa: o agente
 * temporário no fornecedor, a chamada telefônica e as credenciais por
 * tentativa (só hashes). Gravado ANTES de qualquer efeito externo: uma queda
 * deixa rastro para a varredura de órfãos e para a recuperação do relatório.
 *
 * Ciclo: PREPARED → AGENT_CREATED → CALL_PLACED → CALL_ENDED → DELETE_PENDING
 * → DELETED. Desvios: NO_CALL (nada foi discado; agente a excluir, se houver)
 * e AGENT_UNKNOWN (criação sem resposta conclusiva; varredura por nome).
 *
 * O agente só é excluído depois do relatório recebido/recuperado ou do prazo
 * de recuperação vencido e registrado (`report_deadline_at`).
 */
export const TELEPHONY_RESOURCE_STATUSES = [
  'PREPARED',
  'AGENT_CREATED',
  'AGENT_UNKNOWN',
  'CALL_PLACED',
  'CALL_ENDED',
  'NO_CALL',
  'DELETE_PENDING',
  'DELETED',
] as const;
export type TelephonyResourceStatus = (typeof TELEPHONY_RESOURCE_STATUSES)[number];

const statusList = TELEPHONY_RESOURCE_STATUSES.map((s) => `'${s}'`).join(', ');

export const telephonyAttemptResources = pgTable(
  'telephony_attempt_resources',
  {
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    attemptId: uuid('attempt_id').notNull(),
    sessionId: uuid('session_id').notNull(),
    provider: text('provider').notNull(),
    agentName: text('agent_name').notNull(),
    agentRef: text('agent_ref'),
    callRef: text('call_ref'),
    status: text('status').notNull().default('PREPARED'),
    toolCredentialHash: text('tool_credential_hash').notNull(),
    toolCredentialExpiresAt: timestamp('tool_credential_expires_at', {
      withTimezone: true,
    }).notNull(),
    toolCredentialRevokedAt: timestamp('tool_credential_revoked_at', { withTimezone: true }),
    reportCredentialHash: text('report_credential_hash').notNull(),
    reportCredentialExpiresAt: timestamp('report_credential_expires_at', {
      withTimezone: true,
    }).notNull(),
    statusCredentialHash: text('status_credential_hash').notNull(),
    statusCredentialExpiresAt: timestamp('status_credential_expires_at', {
      withTimezone: true,
    }).notNull(),
    /** `session_id` do fornecedor, fixado pelo PRIMEIRO relatório aceito. */
    providerSessionRef: text('provider_session_ref'),
    callEndedAt: timestamp('call_ended_at', { withTimezone: true }),
    reportReceivedAt: timestamp('report_received_at', { withTimezone: true }),
    reportDeadlineAt: timestamp('report_deadline_at', { withTimezone: true }),
    historyCheckedAt: timestamp('history_checked_at', { withTimezone: true }),
    historyChecks: integer('history_checks').notNull().default(0),
    deleteAfter: timestamp('delete_after', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deleteAttempts: integer('delete_attempts').notNull().default(0),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    primaryKey({
      columns: [table.organizationId, table.attemptId],
      name: 'telephony_resources_pk',
    }),
    foreignKey({
      columns: [table.attemptId, table.organizationId],
      foreignColumns: [callAttempts.id, callAttempts.organizationId],
      name: 'telephony_resources_attempt_org_fk',
    }).onDelete('no action'),
    uniqueIndex('telephony_resources_agent_name_uidx').on(table.agentName),
    uniqueIndex('telephony_resources_agent_ref_uidx')
      .on(table.provider, table.agentRef)
      .where(sql`${table.agentRef} IS NOT NULL`),
    uniqueIndex('telephony_resources_tool_hash_uidx').on(table.toolCredentialHash),
    uniqueIndex('telephony_resources_report_hash_uidx').on(table.reportCredentialHash),
    uniqueIndex('telephony_resources_status_hash_uidx').on(table.statusCredentialHash),
    index('telephony_resources_status_idx').on(table.status, table.updatedAt),
    check('telephony_resources_status_chk', sql.raw(`status IN (${statusList})`)),
    check(
      'telephony_resources_deleted_chk',
      sql`(${table.status} = 'DELETED') = (${table.deletedAt} IS NOT NULL)`,
    ),
    check('telephony_resources_version_chk', sql`${table.version} >= 1`),
  ],
);

export type TelephonyAttemptResourceEntity = InferSelectModel<typeof telephonyAttemptResources>;
