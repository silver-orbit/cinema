import { randomUUID } from 'node:crypto';
import type { Mailer, SendEmailInput } from '@/common/mail';

export type FakeMailer = Mailer & {
  readonly sent: (SendEmailInput & { id: string })[];
};

/** Records each send so tests can check recipient, template and data. */
export function createFakeMailer(): FakeMailer {
  const sent: (SendEmailInput & { id: string })[] = [];

  return {
    sent,
    async send(input) {
      const id = randomUUID();
      sent.push({ ...input, id });
      return { id };
    },
  };
}
