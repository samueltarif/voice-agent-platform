CREATE TABLE "telephony_attempt_resources" (
	"organization_id" uuid NOT NULL,
	"attempt_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"agent_name" text NOT NULL,
	"agent_ref" text,
	"call_ref" text,
	"status" text DEFAULT 'PREPARED' NOT NULL,
	"tool_credential_hash" text NOT NULL,
	"tool_credential_expires_at" timestamp with time zone NOT NULL,
	"tool_credential_revoked_at" timestamp with time zone,
	"report_credential_hash" text NOT NULL,
	"report_credential_expires_at" timestamp with time zone NOT NULL,
	"status_credential_hash" text NOT NULL,
	"status_credential_expires_at" timestamp with time zone NOT NULL,
	"provider_session_ref" text,
	"call_ended_at" timestamp with time zone,
	"report_received_at" timestamp with time zone,
	"report_deadline_at" timestamp with time zone,
	"history_checked_at" timestamp with time zone,
	"history_checks" integer DEFAULT 0 NOT NULL,
	"delete_after" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"delete_attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "telephony_resources_pk" PRIMARY KEY("organization_id","attempt_id"),
	CONSTRAINT "telephony_resources_status_chk" CHECK (status IN ('PREPARED', 'AGENT_CREATED', 'AGENT_UNKNOWN', 'CALL_PLACED', 'CALL_ENDED', 'NO_CALL', 'DELETE_PENDING', 'DELETED')),
	CONSTRAINT "telephony_resources_deleted_chk" CHECK (("telephony_attempt_resources"."status" = 'DELETED') = ("telephony_attempt_resources"."deleted_at" IS NOT NULL)),
	CONSTRAINT "telephony_resources_version_chk" CHECK ("telephony_attempt_resources"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "data_deletion_log" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"category" text NOT NULL,
	"record_id" text NOT NULL,
	"reason" text NOT NULL,
	"deleted_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "provider_report_inbox" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"attempt_id" uuid NOT NULL,
	"source" text NOT NULL,
	"digest" text NOT NULL,
	"body" jsonb,
	"body_bytes" integer NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"processing_attempts" integer DEFAULT 0 NOT NULL,
	"lease_owner" text,
	"lease_expires_at" timestamp with time zone,
	"next_attempt_at" timestamp with time zone NOT NULL,
	"result_status" text,
	"result_reasons" text[] DEFAULT '{}'::text[] NOT NULL,
	"last_error" text,
	"processed_at" timestamp with time zone,
	"body_purged_at" timestamp with time zone,
	CONSTRAINT "provider_report_inbox_status_chk" CHECK ("provider_report_inbox"."status" IN ('PENDING', 'PROCESSING', 'PROCESSED', 'FAILED')),
	CONSTRAINT "provider_report_inbox_source_chk" CHECK ("provider_report_inbox"."source" IN ('WEBHOOK', 'HISTORY')),
	CONSTRAINT "provider_report_inbox_purge_chk" CHECK (("provider_report_inbox"."body_purged_at" IS NULL) = ("provider_report_inbox"."body" IS NOT NULL)),
	CONSTRAINT "provider_report_inbox_digest_chk" CHECK ("provider_report_inbox"."digest" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "retention_holds" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"attempt_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"released_at" timestamp with time zone,
	"released_by" text,
	CONSTRAINT "retention_holds_reason_chk" CHECK (char_length("retention_holds"."reason") BETWEEN 1 AND 300)
);
--> statement-breakpoint
ALTER TABLE "outbound_campaigns" ADD COLUMN "dialing_window" jsonb;--> statement-breakpoint
ALTER TABLE "telephony_attempt_resources" ADD CONSTRAINT "telephony_attempt_resources_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telephony_attempt_resources" ADD CONSTRAINT "telephony_resources_attempt_org_fk" FOREIGN KEY ("attempt_id","organization_id") REFERENCES "public"."call_attempts"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_report_inbox" ADD CONSTRAINT "provider_report_inbox_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_report_inbox" ADD CONSTRAINT "provider_report_inbox_attempt_org_fk" FOREIGN KEY ("attempt_id","organization_id") REFERENCES "public"."call_attempts"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retention_holds" ADD CONSTRAINT "retention_holds_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "telephony_resources_agent_name_uidx" ON "telephony_attempt_resources" USING btree ("agent_name");--> statement-breakpoint
CREATE UNIQUE INDEX "telephony_resources_agent_ref_uidx" ON "telephony_attempt_resources" USING btree ("provider","agent_ref") WHERE "telephony_attempt_resources"."agent_ref" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "telephony_resources_tool_hash_uidx" ON "telephony_attempt_resources" USING btree ("tool_credential_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "telephony_resources_report_hash_uidx" ON "telephony_attempt_resources" USING btree ("report_credential_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "telephony_resources_status_hash_uidx" ON "telephony_attempt_resources" USING btree ("status_credential_hash");--> statement-breakpoint
CREATE INDEX "telephony_resources_status_idx" ON "telephony_attempt_resources" USING btree ("status","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "data_deletion_log_record_uidx" ON "data_deletion_log" USING btree ("category","record_id");--> statement-breakpoint
CREATE INDEX "data_deletion_log_org_idx" ON "data_deletion_log" USING btree ("organization_id","deleted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "provider_report_inbox_identity_uidx" ON "provider_report_inbox" USING btree ("organization_id","attempt_id","digest");--> statement-breakpoint
CREATE INDEX "provider_report_inbox_due_idx" ON "provider_report_inbox" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "retention_holds_active_idx" ON "retention_holds" USING btree ("organization_id","attempt_id") WHERE "retention_holds"."released_at" IS NULL;