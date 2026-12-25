import type { Knex } from 'knex';

const userActions = `'user.create','user.update','user.role_change','user.ban','user.unban','user.password_reset','user.cinema_change'`;
const targetActions = `'cinema.create', 'cinema.update', 'cinema.delete', 'cinema.status_change',
  'room.create', 'room.update', 'room.delete', 'room.status_change',
  'room_layout.create', 'room_layout.update', 'room_layout.publish', 'room_layout.delete',
  'seat.status_change',
  'seat_type.create', 'seat_type.update', 'seat_type.delete',
  'movie.create', 'movie.update', 'movie.delete', 'movie.publish', 'movie.archive',
  'movie_version.create', 'movie_version.update', 'movie_version.delete', 'movie_version.status_change',
  'showtime.create', 'showtime.update', 'showtime.publish', 'showtime.cancel', 'showtime.delete',
  'price_list.create', 'price_list.update', 'price_list.delete',
  'combo.create', 'combo.update', 'combo.delete', 'combo.status_change',
  'cinema_combo.create', 'cinema_combo.update', 'cinema_combo.delete',
  'concession.create', 'concession.update', 'concession.delete', 'concession.status_change',
  'cinema_concession.create', 'cinema_concession.update', 'cinema_concession.delete',
  'refund.complete', 'refund.fail', 'reconciliation.close'`;
const accountAction = `, 'refund.account_change'`;

function actionCheck(extra: string) {
  return `ALTER TABLE audit_logs DROP CONSTRAINT audit_logs_action_check,
    ADD CONSTRAINT audit_logs_action_check CHECK (
      (target_type = 'user' AND target_id IS NOT NULL AND action IN (${userActions}))
      OR (target_type = split_part(action, '.', 1)
        AND (target_type IN ('seat_type','cinema_combo','cinema_concession')) = (target_key IS NOT NULL)
        AND action IN (${targetActions}${extra}))
    )`;
}

export async function up(db: Knex) {
  await db.raw(actionCheck(accountAction));
}

export async function down(db: Knex) {
  await db.raw('LOCK TABLE audit_logs IN ACCESS EXCLUSIVE MODE');
  if (await db('audit_logs').where({ action: 'refund.account_change' }).first('id'))
    throw new Error('Cannot downgrade without losing refund account changes');
  await db.raw(actionCheck(''));
}
