import { transferNoteOf } from '@/providers/transfer-note';
import { expect, it } from 'vitest';

it('rebuilds the note PayOS asked the bank to print', () => {
  expect(transferNoteOf('payos', '1234567890123')).toBe('DH7890123');
  expect(transferNoteOf('payos', '1000000000001')).toBe('DH0000001');
});

it('gives each mock attempt its own stable note in the same format', () => {
  const [first, second] = [0, 1].map((n) => transferNoteOf('mock', `mock-order-${n}`));
  expect(first).toMatch(/^DH\d{7}$/);
  expect(second).not.toBe(first);
  expect(transferNoteOf('mock', 'mock-order-0')).toBe(first);
});

it('has no note without a saved payment code', () => {
  expect(transferNoteOf('payos', null)).toBeNull();
  expect(transferNoteOf('mock', null)).toBeNull();
});
