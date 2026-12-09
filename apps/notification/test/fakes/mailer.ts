import type { Mailer, MailMessage } from '@/mail';

export type FakeMailer = Mailer & {
  readonly sent: MailMessage[];
  failNext(error: Error): void;
  failAlways(error: Error | null): void;
};

export function createFakeMailer(): FakeMailer {
  const sent: MailMessage[] = [];
  let nextError: Error | null = null;
  let persistentError: Error | null = null;
  let counter = 0;

  return {
    sent,
    failNext(error: Error) {
      nextError = error;
    },
    failAlways(error: Error | null) {
      persistentError = error;
    },
    async send(message: MailMessage) {
      if (nextError) {
        const err = nextError;
        nextError = null;
        throw err;
      }
      if (persistentError) {
        throw persistentError;
      }

      counter += 1;
      sent.push(message);
      return { messageId: `<fake-msg-${counter}@cinema.local>` };
    },
  };
}
