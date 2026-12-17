import type { Knex } from 'knex';

const DEMO_CONCESSIONS = [
  {
    code: 'DR-DEMO-COLA',
    type: 'drink',
    name: 'Coca-Cola',
    description: 'Cola',
    price: 30000,
    status: 'active',
    offering: { active: true, priceOverride: null },
  },
  {
    code: 'FD-DEMO-POPCORN',
    type: 'food',
    name: 'Bắp caramel',
    description: 'Caramel popcorn',
    price: 45000,
    status: 'active',
    offering: { active: true, priceOverride: null },
  },
  {
    type: 'combo',
    code: 'CB-DEMO-SOLO',
    name: 'Combo Solo Demo',
    description: '1 bắp vừa + 1 nước ngọt (dùng giá mặc định tại rạp demo)',
    price: 79_000,
    status: 'active',
    offering: { active: true, priceOverride: null },
  },
  {
    type: 'combo',
    code: 'CB-DEMO-COUPLE',
    name: 'Combo Couple Demo',
    description: '1 bắp lớn + 2 nước ngọt (giá riêng tại rạp demo)',
    price: 149_000,
    status: 'active',
    offering: { active: true, priceOverride: 129_000 },
  },
  {
    type: 'combo',
    code: 'CB-DEMO-FREE',
    name: 'Combo Voucher 0đ Demo',
    description: 'Concession khuyến mãi giá 0đ tại rạp demo',
    price: 50_000,
    status: 'active',
    offering: { active: true, priceOverride: 0 },
  },
  {
    type: 'combo',
    code: 'CB-DEMO-PAUSED',
    name: 'Combo Ngừng Bán Tại Rạp',
    description: 'Concession active toàn chuỗi nhưng tạm ngừng ở rạp demo',
    price: 95_000,
    status: 'active',
    offering: { active: false, priceOverride: null },
  },
  {
    type: 'combo',
    code: 'CB-DEMO-INACTIVE',
    name: 'Combo Ngừng Toàn Chuỗi',
    description: 'Concession inactive toàn chuỗi dù liên kết rạp đang bật',
    price: 85_000,
    status: 'inactive',
    offering: { active: true, priceOverride: null },
  },
] as const;

/**
 * Seeds demo concessions and cinema offerings for `cinema-demo` (local/staging only).
 * Idempotent: preserves existing catalog rows and cinema offering overrides.
 */
export async function seed(knex: Knex) {
  if (!process.env.SEED_DEMO_PASSWORD) {
    console.log('Demo concession seed skipped: SEED_DEMO_PASSWORD is not set');
    return;
  }

  const created = await knex.transaction(async (trx) => {
    const cinema = await trx<{ id: string; slug: string; status: string }>('cinemas')
      .where({ slug: 'cinema-demo' })
      .whereNot('status', 'closed')
      .first('id');
    if (!cinema) {
      console.log('Demo concession seed skipped: cinema-demo not found or closed');
      return 0;
    }

    await trx('concessions')
      .insert(
        DEMO_CONCESSIONS.map(({ code, type, name, description, price, status }) => ({
          type,
          code,
          name,
          description,
          price,
          status,
        })),
      )
      .onConflict('code')
      .ignore();

    const rows = await trx<{ id: string; code: string }>('concessions')
      .whereIn(
        'code',
        DEMO_CONCESSIONS.map((item) => item.code),
      )
      .select('id', 'code');
    const byCode = new Map(rows.map((row) => [row.code, row.id]));

    let inserted = 0;
    for (const item of DEMO_CONCESSIONS) {
      const concessionId = byCode.get(item.code);
      if (!concessionId) continue;
      const insertedRows = await trx('cinema_concessions')
        .insert({
          cinema_id: cinema.id,
          concession_id: concessionId,
          active: item.offering.active,
          price_override: item.offering.priceOverride,
        })
        .onConflict(['cinema_id', 'concession_id'])
        .ignore()
        .returning<{ concession_id: string }[]>('concession_id');
      inserted += insertedRows.length;
    }
    return inserted;
  });

  console.log(`Demo concession seed: linked ${created} offerings to cinema-demo`);
}
