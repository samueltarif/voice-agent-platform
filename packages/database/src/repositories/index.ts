export * from './organization-repository.js';
export * from './membership-repository.js';
export * from './platform-admin-repository.js';
export * from './commercial-repository.js';
export * from './commercial-plan-source-resolver.js';
export * from './commercial-entitlement-resolver.js';
export * from './commercial-publication-policy.js';
export * from './catalog-repository.js';
export * from './agent-repository.js';
export * from './agent-lifecycle-service.js';
export * from './agent-version-repository.js';
export * from './agent-version-allocator.js';
export * from './agent-draft-service.js';
export * from './agent-draft-discard-service.js';
export * from './agent-publication-service.js';
export * from './audit-repository.js';
export * from './database-executor.js';
export * from './user-organization-context-repository.js';
export * from './outbound-repository.js';
export * from './outbound-campaign-repository.js';
export * from './outbound-batch-scheduler.js';
export * from './knowledge-text-normalizer.js';
export * from './knowledge-chunker.js';
export * from './knowledge-mapping.js';
export * from './knowledge-document-repository.js';
export * from './knowledge-chunk-repository.js';
export * from './knowledge-ingestion-types.js';
export * from './knowledge-ingestion-service.js';
export * from './knowledge-ingestion-resolution.js';
export * from './knowledge-agent-association.js';
export * from './knowledge-version-lock.js';
export * from './knowledge-retrieval-scoring.js';
export * from './knowledge-retrieval-service.js';
export * from './knowledge-repository.js';
export * from './knowledge-document-lock.js';
export * from './knowledge-management-service.js';
export * from './knowledge-retrieval-preview.js';
export * from './knowledge-retrieval-comparison.js';
export * from './knowledge-agent-projection-service.js';
export * from './published-agent-simulation-loader.js';
export * from './knowledge-query-terms.js';
export * from './outbound-persistence-errors.js';
export * from './call-attempt-mapping.js';
export * from './durable-attempt-event-applier.js';
export * from './call-attempt-preparation.js';
export * from './call-attempt-claims.js';
export * from './call-attempt-reconciliation-claim.js';
export * from './call-attempt-recovery.js';
export * from './call-attempt-repository.js';
export * from './call-session-repository.js';
export * from './call-event-trail-repository.js';
export * from './organization-phone-number-repository.js';
export * from './durable-outbound-origination-runner.js';
export * from './call-attempt-queries.js';
export * from './durable-attempt-row-access.js';
export * from './organization-phone-number-types.js';
export * from './durable-session-binding-guard.js';
export * from './outbound-budget-repository.js';
export * from './outbound-budget-queries.js';
export * from './outbound-budget-mapping.js';
export * from './outbound-budget-reserve.js';
export * from './outbound-budget-provision.js';
export * from './outbound-budget-settle.js';
export * from './outbound-budget-release.js';
export * from './durable-guarded-origination-runner.js';
export * from './provider-event-attempt-store.js';
export * from './contact-repository.js';
export * from './contact-suppression-repository.js';
export * from './campaign-lifecycle-repository.js';
export * from './campaign-report-repository.js';
export * from './operations-overview-repository.js';
export * from './scheduling-audit-entry.js';
export * from './lead-repository.js';
export * from './scheduling-calendar-repository.js';
export * from './scheduling-availability-repository.js';
export * from './scheduling-slot-repository.js';
export * from './meeting-booking-steps.js';
export * from './meeting-booking-service.js';
export * from './meeting-cancellation-service.js';
export * from './meeting-queries.js';
export * from './scheduling-session-context-resolver.js';
export * from './scheduling-agent-service.js';
export * from './post-call-reconciliation-service.js';
export type { PostCallAttempt } from './post-call-record.js';
export type { ReviewResolution, ReviewResolutionResult } from './post-call-review.js';
export * from './agent-scheduling-publication-guard.js';
// B2-2/B2-3 (Grupo 2): telefonia nativa durável, caixa de entrada e retenção D-06.
export {
  hashNativeCredential,
  issueNativeAttemptSecrets,
  resolveNativeCredential,
  type NativeCredentialKind,
} from './native-attempt-credentials.js';
export {
  NATIVE_PATHS,
  nativeUrl,
  type NativeTelephonyConfig,
} from './native-origination-prepare.js';
export * from './native-telephony-originator.js';
export * from './native-call-status.js';
export * from './native-tool-gateway.js';
export * from './native-telephony-maintenance.js';
export { NativeReportProcessor, type ReportProcessorDeps } from './report-inbox-processor.js';
export { receiveNativeReport, type ReportIntakeResult } from './report-inbox-intake.js';
export * from './report-retention.js';
