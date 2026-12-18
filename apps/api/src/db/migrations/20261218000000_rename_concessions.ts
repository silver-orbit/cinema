import type { Knex } from 'knex';

const userActions = `'user.create','user.update','user.role_change','user.ban','user.unban','user.password_reset','user.cinema_change'`;
const catalogActions = `'cinema.create', 'cinema.update', 'cinema.delete', 'cinema.status_change',
  'room.create', 'room.update', 'room.delete', 'room.status_change',
  'room_layout.create', 'room_layout.update', 'room_layout.publish', 'room_layout.delete',
  'seat.status_change',
  'seat_type.create', 'seat_type.update', 'seat_type.delete',
  'movie.create', 'movie.update', 'movie.delete', 'movie.publish', 'movie.archive',
  'movie_version.create', 'movie_version.update', 'movie_version.delete', 'movie_version.status_change',
  'showtime.create', 'showtime.update', 'showtime.publish', 'showtime.cancel',
  'price_list.create', 'price_list.update', 'price_list.delete',
  'combo.create', 'combo.update', 'combo.delete', 'combo.status_change',
  'cinema_combo.create', 'cinema_combo.update', 'cinema_combo.delete'`;

// Preserve old action names for immutable audit history.
function actionCheck(up: boolean) {
  const extra = up
    ? ", 'concession.create','concession.update','concession.delete','concession.status_change','cinema_concession.create','cinema_concession.update','cinema_concession.delete'"
    : '';
  return `ALTER TABLE audit_logs DROP CONSTRAINT audit_logs_action_check,
    ADD CONSTRAINT audit_logs_action_check CHECK (
      (target_type = 'user' AND target_id IS NOT NULL AND action IN (${userActions}))
      OR (target_type = split_part(action, '.', 1)
        AND (target_type IN ('seat_type','cinema_combo','cinema_concession')) = (target_key IS NOT NULL)
        AND action IN (${catalogActions}, 'showtime.delete'${extra}))
    )`;
}

async function rename(db: Knex, from: 'combo' | 'concession', to: 'combo' | 'concession') {
  await db.raw(`
    ALTER TABLE ${from}s RENAME TO ${to}s;
    ALTER TABLE cinema_${from}s RENAME TO cinema_${to}s;
    ALTER TABLE cinema_${to}s RENAME COLUMN ${from}_id TO ${to}_id;
    ALTER INDEX cinema_${from}s_${from}_idx RENAME TO cinema_${to}s_${to}_idx;
  `);
  // PostgreSQL keeps the old constraint names when tables are renamed.
  for (const table of [to + 's', 'cinema_' + to + 's']) {
    const constraints = await db('pg_constraint')
      .whereRaw('conrelid = ?::regclass', [table])
      .pluck<string[]>('conname');
    for (const name of constraints) {
      if (name.startsWith(table.replaceAll(to, from) + '_')) {
        await db.raw('ALTER TABLE ?? RENAME CONSTRAINT ?? TO ??', [
          table,
          name,
          name.replaceAll(from, to),
        ]);
      }
    }
  }
}

export async function up(db: Knex) {
  await rename(db, 'combo', 'concession');
  await db.raw(`ALTER TABLE concessions ADD COLUMN type text NOT NULL DEFAULT 'combo'
    CHECK (type IN ('food','drink','combo'))`);
  await db.raw(actionCheck(true));
}

export async function down(db: Knex) {
  // Keep the preflight valid until the migration transaction commits.
  await db.raw('LOCK TABLE concessions, cinema_concessions, audit_logs IN ACCESS EXCLUSIVE MODE');
  if (
    (await db('concessions').whereNot('type', 'combo').first()) ||
    (await db('audit_logs').whereIn('target_type', ['concession', 'cinema_concession']).first())
  ) {
    throw new Error(
      'Cannot downgrade without losing concession types or audit history. Restore a pre-upgrade backup.',
    );
  }
  await db.raw(actionCheck(false));
  await db.raw('ALTER TABLE concessions DROP COLUMN type');
  await rename(db, 'concession', 'combo');
}
