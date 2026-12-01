// Sends one test email. Locally it shows up in Mailpit at http://localhost:8025.
// Usage: npm run mail:test -w apps/notification -- [recipient]
import { loadEnv } from '@/config';
import { createMailer } from './mailer';

const to = process.argv[2] ?? 'test@cinema.local';
const mailer = createMailer(loadEnv());
const { messageId } = await mailer.send({
  to,
  subject: 'Cinema test email',
  text: `Test email from the notification service, sent at ${new Date().toISOString()}.`,
});

console.log(`Sent test email to ${to} (${messageId})`);
