import { createServiceTokenSigner, importServicePrivateKey } from '@repo/backend';

const { AI_URL = 'http://localhost:3003/api/v1', SERVICE_PRIVATE_KEY = '' } = process.env;
const question = process.argv.slice(2).join(' ');
if (!question) throw new Error('Usage: npm run ask -w apps/ai -- "your question"');

const sign = createServiceTokenSigner('api', importServicePrivateKey(SERVICE_PRIVATE_KEY));
const startedAt = performance.now();
const elapsed = () => `${((performance.now() - startedAt) / 1000).toFixed(1)}s`;

const response = await fetch(`${AI_URL}/internal/chat`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${await sign('ai', 'chat:create')}`,
  },
  body: JSON.stringify({ messages: [{ role: 'user', text: question }] }),
});
if (!response.ok || !response.body)
  throw new Error(`ai answered ${response.status}: ${await response.text()}`);

let pending = '';
let firstTextAt = '';
for await (const text of response.body.pipeThrough(new TextDecoderStream())) {
  const lines = (pending + text).split('\n');
  pending = lines.pop() ?? '';
  for (const line of lines.filter((entry) => entry.startsWith('data: {'))) {
    const event = JSON.parse(line.slice('data: '.length)) as { type: string; delta?: string };
    if (event.type === 'error') throw new Error('The model failed, see the log of ai');
    if (event.type !== 'text-delta') continue;
    firstTextAt ||= elapsed();
    process.stdout.write(event.delta ?? '');
  }
}
console.log(`\n(first text ${firstTextAt}, total ${elapsed()})`);
