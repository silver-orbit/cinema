import { randomUUID } from 'node:crypto';
import type { ConversationsRepository, NewAnswer, NewQuestion, StoredMessage } from '@/model';

/** Keeps messages in memory, for tests about the answer and not about Postgres. */
export function memoryConversations() {
  const messages: StoredMessage[] = [];
  const answers: NewAnswer[] = [];
  const repository = {
    ask: async ({ text }: NewQuestion) => {
      const parts = [{ type: 'text', text }];
      const status = 'completed' as const;
      messages.push({ id: randomUUID(), role: 'user', parts, status, createdAt: new Date() });
      return [...messages];
    },
    answer: async (answer: NewAnswer) => {
      answers.push(answer);
      const parts = answer.parts as StoredMessage['parts'];
      messages.push({ ...answer, parts, role: 'assistant', createdAt: new Date() });
    },
  } as unknown as ConversationsRepository;
  return { repository, answers };
}
