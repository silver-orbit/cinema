// Sends all email templates for local verification in Mailpit at http://localhost:8025.
// Usage: npm run mail:test -w apps/notification -- [recipient]
import { EMAIL_TEMPLATES } from '@repo/backend';
import { loadEnv } from '@/config';
import { renderEmailTemplate } from '@/services/emails.templates';
import { createMailer } from './mailer';

const to = process.argv[2] ?? 'test@cinema.local';
const mailer = createMailer(loadEnv());

for (const [index, template] of EMAIL_TEMPLATES.entries()) {
  const code = String((index + 1) * 111111);
  const rendered = renderEmailTemplate(
    template,
    { fullName: 'Nguyen Van A', code, expiresInMinutes: 10 },
    to,
  );
  const { messageId } = await mailer.send({ to, ...rendered });
  console.log(`Sent ${template} email to ${to} (${messageId})`);
}
