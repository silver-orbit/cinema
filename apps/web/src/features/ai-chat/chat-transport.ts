import type { ChatBody } from '@repo/contracts';
import { DefaultChatTransport, type UIMessage } from 'ai';
import { API_BASE, apiStreamFetch } from '@/api/client';

/**
 * Pass it to `useChat` with a UUID as `id`: that is the conversation to continue or to start.
 * A rejected question reaches `error` as an `ApiError`.
 */
export const chatTransport = new DefaultChatTransport<UIMessage>({
  api: `${API_BASE}/ai/chat`,
  fetch: apiStreamFetch,
  prepareSendMessagesRequest: ({ id, messages }) => ({ body: toBody(id, messages) }),
});

/** Sends the new question only: the server has the earlier messages. */
function toBody(conversationId: string, messages: UIMessage[]): ChatBody {
  const question = messages.findLast(({ role }) => role === 'user');
  const texts = question?.parts.flatMap((part) => (part.type === 'text' ? part.text : [])) ?? [];
  return { conversationId, text: texts.join(' ') };
}
