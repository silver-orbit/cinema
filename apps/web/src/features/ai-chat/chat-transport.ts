import type { ChatBody } from '@repo/contracts';
import { DefaultChatTransport } from 'ai';
import { API_BASE, apiStreamFetch } from '@/api/client';
import { textOf } from './chat-message';
import type { ChatUiMessage } from './chat.types';

/**
 * Pass it to `useChat` with a UUID as `id`: that is the conversation to continue or to start.
 * A rejected question reaches `error` as an `ApiError`.
 */
export const chatTransport = new DefaultChatTransport<ChatUiMessage>({
  api: `${API_BASE}/ai/chat`,
  fetch: apiStreamFetch,
  prepareSendMessagesRequest: ({ id, messages }) => ({ body: toBody(id, messages) }),
});

/** Sends the new question only: the server has the earlier messages. */
function toBody(conversationId: string, messages: ChatUiMessage[]): ChatBody {
  const question = messages.findLast(({ role }) => role === 'user');
  return { conversationId, text: question ? textOf(question) : '' };
}
