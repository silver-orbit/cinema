export const EMAIL_TEMPLATES = ['email-verification', 'password-reset', 'email-change'] as const;
export type EmailTemplate = (typeof EMAIL_TEMPLATES)[number];

export const OUTBOX_STATUSES = ['pending', 'sent', 'failed'] as const;
export type OutboxStatus = (typeof OUTBOX_STATUSES)[number];

export const EMAIL_LOG_STATUSES = ['sent', 'failed'] as const;
export type EmailLogStatus = (typeof EMAIL_LOG_STATUSES)[number];

export type OtpEmailData = {
  fullName: string;
  code: string;
  expiresInMinutes: number;
};

export type EmailTemplateDataMap = {
  'email-verification': OtpEmailData;
  'password-reset': OtpEmailData;
  'email-change': OtpEmailData;
};

export type EmailTemplateData<T extends EmailTemplate = EmailTemplate> = EmailTemplateDataMap[T];

export type OutboxMessage = {
  id: string;
  idempotencyKey: string;
  type: EmailTemplate;
  recipient: string;
  payload: Record<string, unknown>;
  status: OutboxStatus;
  attempts: number;
  lastError: string | null;
  availableAt: Date;
  sentAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type EmailLog = {
  id: string;
  messageId: string;
  template: EmailTemplate;
  toEmail: string;
  status: EmailLogStatus;
  providerMessageId: string | null;
  error: string | null;
  createdAt: Date;
};

export type NewOutboxMessage = {
  idempotencyKey: string;
  type: EmailTemplate;
  recipient: string;
  payload: Record<string, unknown>;
  availableAt: Date;
};

export type CreateOrFindOutboxResult = {
  message: OutboxMessage;
  created: boolean;
};

export type MarkOutboxSentParams = {
  id: string;
  type: EmailTemplate;
  recipient: string;
  redactedPayload: Record<string, unknown>;
  providerMessageId: string | null;
  sentAt: Date;
};

export type MarkOutboxRetryParams = {
  id: string;
  attempts: number;
  lastError: string;
  availableAt: Date;
  updatedAt: Date;
};

export type MarkOutboxFailedParams = {
  id: string;
  type: EmailTemplate;
  recipient: string;
  attempts: number;
  lastError: string;
  redactedPayload: Record<string, unknown>;
  failedAt: Date;
};

/** Removes one-time secrets (`code`) from the stored outbox payload once delivery terminates. */
export function redactOutboxPayload(payload: Record<string, unknown>): Record<string, unknown> {
  const { code: _code, ...redacted } = payload;
  return redacted;
}
