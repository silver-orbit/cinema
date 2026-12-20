import type { Knex } from 'knex';

const oldReasons = `'logout','logout_all','session_deleted','session_limit','replay',
  'password_changed','password_reset','account_banned','google_linked','role_changed'`;
const oldActions = `'user.create','user.update','user.role_change','user.ban','user.unban','user.password_reset'`;

export async function up(knex: Knex) {
  await knex.raw(`
    ALTER TABLE users ADD COLUMN cinema_id uuid REFERENCES cinemas ON DELETE RESTRICT;
    DO $$
    DECLARE
      missing text;
    BEGIN
      IF to_regclass(format('%I.employee_cinema_backfill', current_schema())) IS NOT NULL THEN
        IF EXISTS (
          SELECT 1 FROM employee_cinema_backfill b
          LEFT JOIN users u ON u.id = b.user_id
          LEFT JOIN cinemas c ON c.id = b.cinema_id
          WHERE u.id IS NULL OR u.role NOT IN ('staff','manager') OR c.id IS NULL OR c.status = 'closed'
        ) OR EXISTS (SELECT user_id FROM employee_cinema_backfill GROUP BY user_id HAVING count(*) > 1) THEN
          RAISE EXCEPTION 'Invalid or duplicate employee_cinema_backfill mapping. Check user IDs, roles and cinema IDs.';
        END IF;
        UPDATE users u SET cinema_id = b.cinema_id FROM employee_cinema_backfill b WHERE u.id = b.user_id;
      END IF;

      IF EXISTS (SELECT FROM users WHERE cinema_id IS NULL AND (email,role) IN
        (('demo-staff@cinema.local','staff'),('demo-manager@cinema.local','manager'))) THEN
        INSERT INTO cinemas (name,slug,street_address,ward,province,status)
        VALUES ('Rạp Demo','cinema-demo','1 Đường Demo','Phường Demo','TP Hồ Chí Minh','active')
        ON CONFLICT (slug) DO NOTHING;
        UPDATE users SET cinema_id = (SELECT id FROM cinemas WHERE slug = 'cinema-demo' AND status <> 'closed')
        WHERE cinema_id IS NULL AND (email,role) IN
          (('demo-staff@cinema.local','staff'),('demo-manager@cinema.local','manager'));
      END IF;

      SELECT string_agg(role || '=' || n, ', ' ORDER BY role) INTO missing
        FROM (SELECT role, count(*) n FROM users WHERE role IN ('staff','manager')
          AND cinema_id IS NULL GROUP BY role) counts;
      IF missing IS NOT NULL THEN
        RAISE EXCEPTION 'Missing cinema assignment (%). Populate employee_cinema_backfill before retrying.', missing;
      END IF;
    END $$;
    ALTER TABLE users ADD CONSTRAINT users_cinema_scope_check
      CHECK ((role IN ('staff','manager')) = (cinema_id IS NOT NULL));
    CREATE INDEX users_cinema_idx ON users (cinema_id) WHERE cinema_id IS NOT NULL;

    ALTER TABLE auth_sessions DROP CONSTRAINT auth_sessions_revoked_reason_check,
      ADD CONSTRAINT auth_sessions_revoked_reason_check CHECK (revoked_reason IN (${oldReasons},'cinema_changed'));

    ALTER TABLE audit_logs DROP CONSTRAINT audit_logs_action_check,
      DROP CONSTRAINT audit_logs_target_type_check,
      ADD COLUMN cinema_id uuid REFERENCES cinemas ON DELETE RESTRICT,
      ALTER COLUMN target_id DROP NOT NULL,
      ADD COLUMN target_key text CHECK (btrim(target_key) <> ''),
      ADD CONSTRAINT audit_logs_target_check CHECK (num_nonnulls(target_id, target_key) = 1),
      ADD CONSTRAINT audit_logs_action_check CHECK (
        (target_type = 'user' AND target_id IS NOT NULL AND action IN (${oldActions},'user.cinema_change'))
        OR (target_type = split_part(action, '.', 1)
          AND (target_type IN ('seat_type','cinema_combo')) = (target_key IS NOT NULL)
          AND action IN (
            'cinema.create', 'cinema.update', 'cinema.delete', 'cinema.status_change',
            'room.create', 'room.update', 'room.delete', 'room.status_change',
            'room_layout.create', 'room_layout.update', 'room_layout.publish', 'room_layout.delete',
            'seat.status_change',
            'seat_type.create', 'seat_type.update', 'seat_type.delete',
            'movie.create', 'movie.update', 'movie.delete', 'movie.publish', 'movie.archive',
            'movie_version.create', 'movie_version.update', 'movie_version.delete', 'movie_version.status_change',
            'showtime.create', 'showtime.update', 'showtime.publish', 'showtime.cancel',
            'price_list.create', 'price_list.update', 'price_list.delete',
            'combo.create', 'combo.update', 'combo.delete', 'combo.status_change',
            'cinema_combo.create', 'cinema_combo.update', 'cinema_combo.delete'
          ))
      );
    CREATE INDEX audit_logs_cinema_idx ON audit_logs (cinema_id, created_at) WHERE cinema_id IS NOT NULL;
    CREATE INDEX audit_logs_key_idx ON audit_logs (target_type,target_key,created_at) WHERE target_key IS NOT NULL;
  `);
}

export async function down(knex: Knex) {
  await knex.raw(`
    DO $$ BEGIN
      IF EXISTS (SELECT FROM audit_logs WHERE action NOT IN (${oldActions}) OR cinema_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Cannot downgrade cinema scope without losing audit history. Restore a pre-upgrade backup.';
      END IF;
    END $$;
    ALTER TABLE audit_logs DROP CONSTRAINT audit_logs_action_check,
      DROP CONSTRAINT audit_logs_target_check, DROP COLUMN cinema_id, DROP COLUMN target_key,
      ALTER COLUMN target_id SET NOT NULL,
      ADD CONSTRAINT audit_logs_action_check CHECK (action IN (${oldActions})),
      ADD CONSTRAINT audit_logs_target_type_check CHECK (target_type = 'user');
    UPDATE auth_sessions SET revoked_reason = 'logout_all' WHERE revoked_reason = 'cinema_changed';
    ALTER TABLE auth_sessions DROP CONSTRAINT auth_sessions_revoked_reason_check,
      ADD CONSTRAINT auth_sessions_revoked_reason_check CHECK (revoked_reason IN (${oldReasons}));
    ALTER TABLE users DROP COLUMN cinema_id;
  `);
}
