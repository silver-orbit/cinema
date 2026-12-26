import { describe, expect, it } from 'vitest';
import { isOver, toTimeRange } from '@/tools/time-range';

it.each([
  ['a morning', { timeFrom: '06:00', timeTo: '12:00' }],
  ['a night that passes midnight', { timeFrom: '22:00', timeTo: '02:00' }],
  ['an evening until the end of the day', { timeFrom: '18:00', timeTo: '05:00' }],
  ['one open end', { timeFrom: '20:00', timeTo: undefined }],
])('keeps %s', (_case, range) => {
  expect(toTimeRange(range)).toEqual(range);
});

it('reads midnight to noon as before noon', () => {
  expect(toTimeRange({ timeFrom: '00:00', timeTo: '12:00' })).toEqual({ timeTo: '12:00' });
});

it('reads nine to nine as from nine', () => {
  expect(toTimeRange({ timeFrom: '09:00', timeTo: '09:00' })).toEqual({ timeFrom: '09:00' });
});

describe('isOver', () => {
  const now = new Date('2026-12-25T13:06:00+07:00');

  it.each([
    ['hours that passed today', '12:00', '2026-12-25', true],
    ['hours still to come', '18:00', '2026-12-25', false],
    ['the same hours tomorrow', '12:00', '2026-12-26', false],
    ['midnight, which ends the day', '00:30', '2026-12-25', false],
    ['a whole day', undefined, '2026-12-25', false],
  ])('%s', (_case, timeTo, showDate, expected) => {
    expect(isOver(timeTo, showDate, now)).toBe(expected);
  });
});
