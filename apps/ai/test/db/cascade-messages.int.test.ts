import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as createConversations from '@/db/migrations/20261225000000_create_conversations';
import * as cascadeMessages from '@/db/migrations/20261225000100_cascade_messages';
import { testDatabase } from '../support/database';

describe('migration cascade_messages', () => {
  const { db, schema } = testDatabase();

  it('deletes messages with their conversation, and can be rolled back', async () => {
    await db.raw('CREATE SCHEMA ??', [schema]);
    await db.transaction(createConversations.up);
    await db.transaction(cascadeMessages.up);

    await addConversation();
    await db('conversations').delete();
    expect(await db('messages')).toEqual([]);

    await db.transaction(cascadeMessages.down);
    await addConversation();
    await expect(db('conversations').delete()).rejects.toThrow(/foreign key/);
  });

  async function addConversation() {
    const id = randomUUID();
    await db('conversations').insert({ id, user_id: randomUUID(), title: 'Hi' });
    await db('messages').insert({
      conversation_id: id,
      role: 'user',
      parts: '[]',
      status: 'completed',
    });
  }
});
