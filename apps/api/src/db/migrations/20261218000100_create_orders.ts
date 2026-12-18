import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw(`
    DO $$
    DECLARE conflicts text;
    BEGIN
      SELECT string_agg(relname, ', ' ORDER BY relname) INTO conflicts
      FROM pg_class WHERE relnamespace = current_schema()::regnamespace
        AND relname IN ('orders','order_seats','order_concessions');
      IF conflicts IS NOT NULL THEN
        RAISE EXCEPTION 'Order tables already exist in schema %: %. Check migration history.', current_schema(), conflicts;
      END IF;
      IF EXISTS (
        SELECT FROM showtimes s LEFT JOIN room_layouts l ON (l.id,l.room_id)=(s.layout_id,s.room_id)
        WHERE s.status = 'published' AND l.id IS NULL
      ) THEN
        RAISE EXCEPTION 'Published screenings reference an invalid room layout';
      END IF;
    END $$;

    ALTER TABLE showtimes ADD CONSTRAINT showtimes_id_layout_key UNIQUE (id, layout_id);
    ALTER TABLE seats ADD CONSTRAINT seats_id_layout_key UNIQUE (id, layout_id);

    CREATE TABLE orders (
      id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      booking_code      text NOT NULL UNIQUE CHECK (booking_code = upper(btrim(booking_code)) AND booking_code <> ''),
      showtime_id       uuid NOT NULL REFERENCES showtimes ON DELETE RESTRICT,
      user_id           uuid REFERENCES users ON DELETE RESTRICT,
      guest_session_hash text CHECK (guest_session_hash ~ '^[0-9a-f]{64}$'),
      contact_name      text NOT NULL CHECK (btrim(contact_name) <> ''),
      contact_email     text NOT NULL CHECK (btrim(contact_email) <> ''),
      cinema_name       text NOT NULL CHECK (btrim(cinema_name) <> ''),
      room_name         text NOT NULL CHECK (btrim(room_name) <> ''),
      movie_title       text NOT NULL CHECK (btrim(movie_title) <> ''),
      start_at          timestamptz NOT NULL,
      status            text NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending','pending_payment','paid','expired','cancelled')),
      version           integer NOT NULL DEFAULT 1 CHECK (version > 0),
      total_amount      integer NOT NULL CHECK (total_amount >= 0),
      idempotency_key   uuid NOT NULL,
      request_hash      text NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
      expires_at        timestamptz NOT NULL,
      confirmed_at      timestamptz,
      payment_expires_at timestamptz,
      paid_at           timestamptz,
      cancelled_at      timestamptz,
      tickets_collected_at timestamptz,
      tickets_collected_by uuid REFERENCES users ON DELETE RESTRICT,
      concessions_collected_at timestamptz,
      concessions_collected_by uuid REFERENCES users ON DELETE RESTRICT,
      created_at        timestamptz NOT NULL DEFAULT now(),
      updated_at        timestamptz NOT NULL DEFAULT now(),
      UNIQUE (id, showtime_id),
      CONSTRAINT orders_owner_check CHECK (num_nonnulls(user_id, guest_session_hash) = 1),
      CONSTRAINT orders_window_check CHECK (
        expires_at > created_at AND (confirmed_at IS NULL) = (payment_expires_at IS NULL)
        AND (confirmed_at IS NULL OR (confirmed_at >= created_at AND payment_expires_at > confirmed_at
          AND payment_expires_at <= expires_at AND total_amount > 0))
      ),
      CONSTRAINT orders_status_checkpoints CHECK (
        (status <> 'pending' OR confirmed_at IS NULL)
        AND (status NOT IN ('pending_payment','paid') OR confirmed_at IS NOT NULL)
        AND (status <> 'paid' OR paid_at IS NOT NULL)
        AND (paid_at IS NULL OR (status IN ('paid','cancelled') AND confirmed_at IS NOT NULL AND paid_at >= confirmed_at))
        AND (status = 'cancelled') = (cancelled_at IS NOT NULL)
        AND (cancelled_at IS NULL OR cancelled_at >= coalesce(paid_at,confirmed_at,created_at))
      ),
      CONSTRAINT orders_collection_check CHECK (
        (tickets_collected_at IS NULL) = (tickets_collected_by IS NULL)
        AND (concessions_collected_at IS NULL) = (concessions_collected_by IS NULL)
        AND (tickets_collected_at IS NULL OR (status='paid' AND tickets_collected_at >= paid_at))
        AND (concessions_collected_at IS NULL OR (status='paid' AND concessions_collected_at >= paid_at))
      )
    );
    CREATE UNIQUE INDEX orders_customer_open_key ON orders (user_id,showtime_id)
      WHERE user_id IS NOT NULL AND status IN ('pending','pending_payment');
    CREATE UNIQUE INDEX orders_guest_open_key ON orders (guest_session_hash,showtime_id)
      WHERE guest_session_hash IS NOT NULL AND status IN ('pending','pending_payment');
    CREATE UNIQUE INDEX orders_customer_retry_key ON orders (user_id,idempotency_key) WHERE user_id IS NOT NULL;
    CREATE UNIQUE INDEX orders_guest_retry_key ON orders (guest_session_hash,idempotency_key) WHERE guest_session_hash IS NOT NULL;
    CREATE INDEX orders_customer_history_idx ON orders (user_id,created_at DESC) WHERE user_id IS NOT NULL;
    CREATE INDEX orders_showtime_status_idx ON orders (showtime_id,status);
    CREATE INDEX orders_expiry_idx ON orders (expires_at) WHERE status IN ('pending','pending_payment');

    CREATE TABLE order_seats (
      order_id       uuid NOT NULL,
      seat_id        uuid NOT NULL,
      showtime_id    uuid NOT NULL,
      layout_id      uuid NOT NULL,
      seat_label     text NOT NULL CHECK (btrim(seat_label) <> ''),
      seat_type_code text NOT NULL CHECK (btrim(seat_type_code) <> ''),
      max_occupancy  smallint NOT NULL CHECK (max_occupancy BETWEEN 1 AND 4),
      unit_amount    integer NOT NULL CHECK (unit_amount >= 0),
      released_at    timestamptz,
      PRIMARY KEY (order_id, seat_id),
      FOREIGN KEY (order_id, showtime_id) REFERENCES orders (id, showtime_id) ON DELETE RESTRICT,
      FOREIGN KEY (showtime_id, layout_id) REFERENCES showtimes (id, layout_id) ON DELETE RESTRICT,
      FOREIGN KEY (seat_id, layout_id) REFERENCES seats (id, layout_id) ON DELETE RESTRICT
    );
    CREATE UNIQUE INDEX order_seats_occupied_key ON order_seats (showtime_id,seat_id) WHERE released_at IS NULL;
    CREATE INDEX order_seats_current_idx ON order_seats (seat_id) WHERE released_at IS NULL;

    CREATE TABLE order_concessions (
      order_id         uuid NOT NULL REFERENCES orders ON DELETE RESTRICT,
      concession_id    uuid NOT NULL REFERENCES concessions ON DELETE RESTRICT,
      concession_name  text NOT NULL CHECK (btrim(concession_name) <> ''),
      quantity         integer NOT NULL CHECK (quantity > 0),
      unit_amount      integer NOT NULL CHECK (unit_amount >= 0),
      PRIMARY KEY (order_id, concession_id)
    );
    CREATE INDEX order_concessions_product_idx ON order_concessions (concession_id);
  `);
}

export async function down(db: Knex) {
  // Keep the preflight valid until the migration transaction commits.
  await db.raw('LOCK TABLE orders, order_seats, order_concessions IN ACCESS EXCLUSIVE MODE');
  if (await db('orders').first('id')) {
    throw new Error('Cannot downgrade while orders exist. Restore a pre-upgrade backup.');
  }
  await db.raw(`
    DROP TABLE order_concessions, order_seats, orders;
    ALTER TABLE seats DROP CONSTRAINT seats_id_layout_key;
    ALTER TABLE showtimes DROP CONSTRAINT showtimes_id_layout_key;
  `);
}
