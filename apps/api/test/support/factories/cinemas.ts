import { randomUUID } from 'node:crypto';

export function makeCinemaRow(id = randomUUID()) {
  return {
    id,
    name: 'Cinema',
    slug: 'cinema-' + id,
    street_address: '1 Main',
    ward: 'A',
    province: 'B',
    status: 'active',
  };
}
