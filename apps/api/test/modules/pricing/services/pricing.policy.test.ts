import { type PriceListDetail } from '@/modules/pricing/model/price-lists.model';
import { calculateSeatPrice } from '@/modules/pricing/services/pricing.policy';
import { describe, expect, it } from 'vitest';

const screening = {
  cinemaId: 'A',
  showDate: '2026-12-20',
  dimension: '3D',
  experience: 'IMAX',
} as const;
const seat = { code: 'VIP', maxOccupancy: 1 };
const chain: PriceListDetail = {
  id: 'chain',
  name: 'Chain',
  cinemaId: null,
  active: true,
  validFrom: '2026-12-20',
  validTo: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  seatPrices: [{ priceListId: 'chain', seatTypeCode: 'VIP', amount: 90000 }],
  dimensionSurcharges: [{ priceListId: 'chain', dimension: '3D', amount: 20000 }],
  experienceSurcharges: [{ priceListId: 'chain', experience: 'IMAX', amount: 40000 }],
  weekdaySurcharges: [{ priceListId: 'chain', weekday: 7, amount: 10000 }],
};
const local: PriceListDetail = {
  ...chain,
  id: 'local',
  cinemaId: 'A',
  validTo: '2026-12-20',
  seatPrices: [{ priceListId: 'local', seatTypeCode: 'VIP', amount: 100000 }],
  dimensionSurcharges: [],
  experienceSurcharges: [],
  weekdaySurcharges: [{ priceListId: 'local', weekday: 7, amount: 15000 }],
};

describe('seat pricing', () => {
  it('resolves each component separately on inclusive business dates', () => {
    expect(calculateSeatPrice(screening, seat, [chain, local])).toEqual({
      base: 100000,
      dimensionAmount: 20000,
      experienceAmount: 40000,
      weekdayAmount: 15000,
      total: 175000,
    });
  });

  it.each([2, 3])('charges only format fees per guest for capacity %i', (maxOccupancy) => {
    expect(calculateSeatPrice(screening, { ...seat, maxOccupancy }, [local, chain])?.total).toBe(
      115000 + 60000 * maxOccupancy,
    );
  });

  it('honors zero overrides for both base price and fees', () => {
    const free = {
      ...local,
      seatPrices: [{ priceListId: 'local', seatTypeCode: 'VIP', amount: 0 }],
      weekdaySurcharges: [{ priceListId: 'local', weekday: 7 as const, amount: 0 }],
    };
    expect(calculateSeatPrice(screening, seat, [chain, free])?.total).toBe(60000);
  });

  it.each([
    { cinemaId: 'B' },
    { active: false },
    { validTo: '2026-12-19', validFrom: '2026-12-01' },
    { validFrom: '2026-12-21', validTo: null },
  ])('ignores an inapplicable list %o', (changes) => {
    expect(calculateSeatPrice(screening, seat, [chain, { ...local, ...changes }])?.total).toBe(
      160000,
    );
  });

  it('defaults missing surcharges to zero', () => {
    expect(
      calculateSeatPrice(
        { ...screening, dimension: '2D', experience: 'STANDARD', showDate: '2026-12-21' },
        seat,
        [chain],
      )?.total,
    ).toBe(90000);
  });

  it('reports missing base prices even when surcharges match', () => {
    expect(calculateSeatPrice(screening, { ...seat, code: 'COUPLE' }, [chain])).toBeNull();
  });
});
