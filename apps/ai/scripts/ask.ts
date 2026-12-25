import { createServiceTokenSigner, importServicePrivateKey } from '@repo/backend';
import { randomUUID } from 'node:crypto';

const DEV_USER_ID = '00000000-0000-4000-8000-000000000000';

const { AI_URL = 'http://localhost:3003/api/v1', SERVICE_PRIVATE_KEY = '' } = process.env;
const args = process.argv.slice(2);
const full = args.includes('--full');
const chatAt = args.indexOf('--chat');
const conversationId = chatAt === -1 ? randomUUID() : args[chatAt + 1];
const question = args
  .filter((arg, i) => arg !== '--full' && (chatAt === -1 || (i !== chatAt && i !== chatAt + 1)))
  .join(' ');
if (!question) throw new Error('Usage: npm run ask -- [--full] [--chat <id>] "your question"');

const sign = createServiceTokenSigner('api', importServicePrivateKey(SERVICE_PRIVATE_KEY));
const startedAt = performance.now();
const elapsed = () => `${((performance.now() - startedAt) / 1000).toFixed(1)}s`;

const response = await fetch(`${AI_URL}/internal/chat`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${await sign('ai', 'chat:create')}`,
  },
  body: JSON.stringify({ userId: DEV_USER_ID, conversationId, text: question }),
});
if (!response.ok || !response.body)
  throw new Error(`ai answered ${response.status}: ${await response.text()}`);

let pending = '';
let firstTextAt = '';
for await (const text of response.body.pipeThrough(new TextDecoderStream())) {
  const lines = (pending + text).split('\n');
  pending = lines.pop() ?? '';
  for (const line of lines.filter((entry) => entry.startsWith('data: {'))) {
    const event = JSON.parse(line.slice('data: '.length)) as StreamEvent;
    if (event.type === 'error') throw new Error('The model failed, see the log of ai');
    if (full) printLookup(event);
    if (event.type !== 'text-delta') continue;
    firstTextAt ||= elapsed();
    process.stdout.write(event.delta ?? '');
  }
}
console.log(`\nAsk more with: --chat ${conversationId}`);
console.log(`(first text ${firstTextAt}, total ${elapsed()})`);

type StreamEvent = {
  type: string;
  delta?: string;
  toolName?: string;
  input?: unknown;
  output?: unknown;
};

/** Shows what the model asked for and the data behind refs such as `[s1]`. */
function printLookup({ type, toolName, input, output }: StreamEvent): void {
  if (type === 'tool-input-available') console.log(`${toolName} ${JSON.stringify(input)}`);
  if (type === 'tool-output-available') console.log(`${JSON.stringify(output, null, 2)}\n`);
}
