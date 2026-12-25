import { matchesTransferNote } from '@/modules/refunds/services/transfer-note.policy';
import { expect, it } from 'vitest';

const expected = ['DH1234567', 'DH7654321'];

it.each(['DH1234567', 'dh7654321', 'CT nhanh 247 DH1234567 GD 998877', 'MBVCB.123.DH1234567.CT'])(
  'accepts a receipt of the order: %s',
  (text) => {
    expect(matchesTransferNote(text, expected)).toBe(true);
  },
);

it.each([
  ['another note', 'DH0000000'],
  ['digits only', '1234567'],
  ['too few digits', 'DH123456'],
  ['more digits than a note has', 'DH12345678'],
  ['several guesses at once', 'DH0000000 DH1234567'],
])('rejects %s', (_case, text) => {
  expect(matchesTransferNote(text, expected)).toBe(false);
});

it('accepts the same note written twice, and nothing when no payment exists', () => {
  expect(matchesTransferNote('DH1234567-DH1234567', expected)).toBe(true);
  expect(matchesTransferNote('DH1234567', [])).toBe(false);
});
