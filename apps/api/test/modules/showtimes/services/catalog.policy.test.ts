import { expect, it } from 'vitest';
import { businessMinute } from '@/modules/showtimes/services/catalog.policy';

it.each([
  ['05:00', false, 0],
  ['06:30', false, 90],
  ['23:00', false, 1080],
  ['00:30', false, 1170],
  ['04:59', false, 1439],
  ['05:00', true, 1440],
  ['02:00', true, 1260],
])('counts %s (end=%s) as minute %i of the business day', (time, end, minute) => {
  expect(businessMinute(time, end)).toBe(minute);
});
