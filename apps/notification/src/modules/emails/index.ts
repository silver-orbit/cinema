export { createEmailsModule, type EmailsModuleDeps } from './emails.module';
export { EmailsController } from './http/emails.controller';
export { sendEmailHandler } from './http/emails.routes';
export {
  sendEmailBodySchema,
  sendEmailDtoSchema,
  sendEmailResponseSchema,
  toSendEmailDto,
  type SendEmailBody,
  type SendEmailDto,
  type SendEmailResponse,
} from './http/emails.dto';
export {
  EMAIL_LOG_STATUSES,
  EMAIL_TEMPLATES,
  OUTBOX_STATUSES,
  redactOutboxPayload,
  type EmailLog,
  type EmailLogStatus,
  type EmailTemplate,
  type EmailTemplateData,
  type EmailTemplateDataMap,
  type OtpEmailData,
  type OutboxMessage,
  type OutboxStatus,
} from './model/emails.model';
export { EmailsRepository } from './model/emails.repository';
export {
  MAX_SEND_ATTEMPTS,
  nextSendLease,
  planFailureOutcome,
  RETRY_BACKOFF_MINUTES,
  RETRY_BATCH_SIZE,
  RETRY_INTERVAL_MS,
  SEND_LEASE_MS,
  type FailureOutcome,
} from './services/emails.policy';
export {
  EmailsService,
  type EmailsRepositoryPort,
  type SendEmailInput,
  type SendEmailResult,
} from './services/emails.service';
export { escapeHtml, renderEmailTemplate, type RenderedEmail } from './services/emails.templates';
