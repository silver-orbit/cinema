import { CHAT_MAX_MESSAGES, CHAT_MAX_TEXT_LENGTH, type ChatTurn } from '@repo/contracts';
import { DefaultChatTransport, type UIMessage } from 'ai';
import { API_BASE, apiStreamFetch } from '@/api/client';

/** Pass it to `useChat`. A rejected question reaches `error` as an `ApiError`. */
export const chatTransport = new DefaultChatTransport<UIMessage>({
  api: `${API_BASE}/ai/chat`,
  fetch: apiStreamFetch,
  prepareSendMessagesRequest: ({ messages }) => ({ body: { messages: toTurns(messages) } }),
});

/** Sends recent text only: the server never trusts lookup results from the browser. */
export function toTurns(messages: UIMessage[]): ChatTurn[] {
  return messages
    .map(toTurn)
    .filter(({ text }) => text !== '')
    .slice(-CHAT_MAX_MESSAGES);
}

function toTurn({ role, parts }: UIMessage): ChatTurn {
  const text = parts
    .flatMap((part) => (part.type === 'text' ? part.text : []))
    .join(' ')
    .trim();
  if (role === 'user') return { role, text };
  return { role: 'assistant', text: text.slice(0, CHAT_MAX_TEXT_LENGTH) };
}
