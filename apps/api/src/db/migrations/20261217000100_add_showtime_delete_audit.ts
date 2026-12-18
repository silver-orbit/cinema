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

function actionCheck(extra: string) {
  return `ALTER TABLE audit_logs DROP CONSTRAINT audit_logs_action_check,
    ADD CONSTRAINT audit_logs_action_check CHECK (
      (target_type = 'user' AND target_id IS NOT NULL AND action IN (${userActions}))
      OR (target_type = split_part(action, '.', 1)
        AND (target_type IN ('seat_type','cinema_combo')) = (target_key IS NOT NULL)
        AND action IN (${catalogActions}${extra}))
    )`;
}

/** Deleting a draft screening is audited like every other catalog write. */
export async function up(knex: Knex) {
  await knex.raw(actionCheck(`, 'showtime.delete'`));
}

export async function down(knex: Knex) {
  await knex.raw(`
    DO $$ BEGIN
      IF EXISTS (SELECT FROM audit_logs WHERE action = 'showtime.delete') THEN
        RAISE EXCEPTION 'Cannot downgrade without losing showtime.delete audit history. Restore a pre-upgrade backup.';
      END IF;
    END $$;
  `);
  await knex.raw(actionCheck(''));
}
