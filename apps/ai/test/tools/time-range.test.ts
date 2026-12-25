import { expect, it } from 'vitest';
import { toTimeRange } from '@/tools/time-range';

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
