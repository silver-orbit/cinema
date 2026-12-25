import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as createConversations from '@/db/migrations/20261225000000_create_conversations';
import { testDatabase } from '../support/database';

describe('migration create_conversations', () => {
  const { db, schema } = testDatabase();
  const tables = async () =>
    (await db('pg_tables')
      .where({ schemaname: schema })
      .orderBy('tablename')
      .pluck('tablename')) as string[];

  it('creates both tables, removes them, and creates them again', async () => {
    await db.raw('CREATE SCHEMA ??', [schema]);

    await db.transaction(createConversations.up);
    expect(await tables()).toEqual(['conversations', 'messages']);

    await db.transaction(createConversations.down);
    expect(await tables()).toEqual([]);

    await db.transaction(createConversations.up);
    expect(await tables()).toEqual(['conversations', 'messages']);
  });

  it('stores the messages of a conversation', async () => {
    const message = await makeMessage();

    const [saved] = await db('messages').insert(message).returning<object[]>('*');

    expect(saved).toMatchObject({ parts: [{ type: 'text', text: 'Hi' }], model: null });
  });

  it.each([
    ['an unknown role', { role: 'system' }, /messages_role_check/],
    ['an unknown status', { status: 'pending' }, /messages_status_check/],
    ['a missing conversation', { conversation_id: randomUUID() }, /foreign key/],
  ])('rejects %s', async (_case, change, error) => {
    const message = await makeMessage();

    await expect(db('messages').insert({ ...message, ...change })).rejects.toThrow(error);
  });

  async function makeMessage() {
    const [conversation] = await db('conversations')
      .insert({ user_id: randomUUID(), title: 'Hi' })
      .returning<{ id: string }[]>('id');
    return {
      conversation_id: conversation!.id,
      role: 'user',
      parts: JSON.stringify([{ type: 'text', text: 'Hi' }]),
      status: 'completed',
    };
  }
});
