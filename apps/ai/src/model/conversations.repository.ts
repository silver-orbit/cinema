import type { Db } from '@repo/backend/database';
import type { ChatMessage, Page } from '@repo/contracts';
import type {
  Conversation,
  ConversationKey,
  NewAnswer,
  NewQuestion,
  StoredMessage,
} from './conversations.model';

type ConversationRow = {
  id: string;
  user_id: string;
  title: string;
  updated_at: Date;
};

type MessageRow = {
  id: string;
  conversation_id: string;
  role: ChatMessage['role'];
  parts: ChatMessage['parts'];
  status: ChatMessage['status'];
  created_at: Date;
};

const CONVERSATION_COLUMNS = ['id', 'title', 'updated_at'] as const;
const MESSAGE_COLUMNS = ['id', 'role', 'parts', 'status', 'created_at'] as const;

export class ConversationsRepository {
  constructor(private readonly db: Db) {}

  /** Saves the question and returns the latest messages, or undefined when the id is not theirs. */
  ask(question: NewQuestion): Promise<StoredMessage[] | undefined> {
    const { id, userId, title, text, historySize } = question;
    return this.db.transaction(async (trx) => {
      // Also locks the conversation, so two questions at once are saved one after the other.
      const [conversation] = await trx('conversations')
        .insert({ id, user_id: userId, title })
        .onConflict('id')
        .merge({ updated_at: trx.fn.now() })
        .where('conversations.user_id', userId)
        .returning('id');
      if (!conversation) return undefined;

      await trx('messages').insert({
        conversation_id: id,
        role: 'user',
        parts: JSON.stringify([{ type: 'text', text }]),
        status: 'completed',
        created_at: trx.raw('clock_timestamp()'),
      });
      return latestMessages(trx, id, historySize);
    });
  }

  async answer(answer: NewAnswer): Promise<void> {
    await this.db('messages').insert({
      id: answer.id,
      conversation_id: answer.conversationId,
      role: 'assistant',
      parts: JSON.stringify(answer.parts),
      status: answer.status,
      model: answer.model,
      input_tokens: answer.inputTokens,
      output_tokens: answer.outputTokens,
    });
  }

  async list(userId: string, page: number, limit: number): Promise<Page<Conversation>> {
    const owned = () => this.db<ConversationRow>('conversations').where({ user_id: userId });
    const [rows, [counted]] = await Promise.all([
      owned()
        .orderBy([
          { column: 'updated_at', order: 'desc' },
          { column: 'id', order: 'desc' },
        ])
        .limit(limit)
        .offset((page - 1) * limit)
        .select(...CONVERSATION_COLUMNS),
      owned().count<{ total: string }[]>({ total: '*' }),
    ]);
    return { items: rows.map(toConversation), page, limit, total: Number(counted?.total ?? 0) };
  }

  async find(key: ConversationKey): Promise<Conversation | undefined> {
    const row = await this.owned(key).first(...CONVERSATION_COLUMNS);
    return row && toConversation(row);
  }

  messages(conversationId: string, limit: number): Promise<StoredMessage[]> {
    return latestMessages(this.db, conversationId, limit);
  }

  async rename(key: ConversationKey, title: string): Promise<Conversation | undefined> {
    const [row] = await this.owned(key)
      .update({ title })
      .returning([...CONVERSATION_COLUMNS]);
    return row && toConversation(row);
  }

  async delete(key: ConversationKey): Promise<boolean> {
    return (await this.owned(key).delete()) > 0;
  }

  private owned({ id, userId }: ConversationKey) {
    return this.db<ConversationRow>('conversations').where({ id, user_id: userId });
  }
}

/** Oldest first. */
async function latestMessages(
  db: Db,
  conversationId: string,
  limit: number,
): Promise<StoredMessage[]> {
  const rows = await db<MessageRow>('messages')
    .where({ conversation_id: conversationId })
    .orderBy([
      { column: 'created_at', order: 'desc' },
      { column: 'id', order: 'desc' },
    ])
    .limit(limit)
    .select(...MESSAGE_COLUMNS);
  return rows.reverse().map(({ created_at, ...row }) => ({ ...row, createdAt: created_at }));
}

function toConversation(row: Omit<ConversationRow, 'user_id'>): Conversation {
  return { id: row.id, title: row.title, updatedAt: row.updated_at };
}
