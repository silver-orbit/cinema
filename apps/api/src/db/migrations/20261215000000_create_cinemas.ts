import type { Knex } from 'knex';

export async function up(knex: Knex) {
  await knex.raw(`
    DO $$
    DECLARE
      conflicts text;
    BEGIN
      SELECT string_agg(relname, ', ' ORDER BY relname) INTO conflicts
      FROM pg_class
      WHERE relnamespace = current_schema()::regnamespace
        AND relname IN ('cinemas', 'rooms', 'room_layouts', 'seat_types', 'seats', 'combos',
                        'cinema_combos', 'movies', 'movie_versions',
                        'showtimes', 'price_lists', 'seat_prices', 'dimension_surcharges',
                        'experience_surcharges', 'weekday_surcharges');
      IF conflicts IS NOT NULL THEN
        RAISE EXCEPTION 'Catalog tables already exist in schema %: %. Check Knex migration history before retrying.',
          current_schema(), conflicts;
      END IF;
    END $$;

    CREATE FUNCTION catalog_distinct_values(items anyarray) RETURNS boolean
    LANGUAGE sql IMMUTABLE STRICT AS $$
      SELECT cardinality(items) = count(DISTINCT item) FROM unnest(items) AS item
    $$;

    CREATE TABLE cinemas (
      id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name            text NOT NULL CHECK (btrim(name) <> ''),
      slug            text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
      street_address  text NOT NULL CHECK (btrim(street_address) <> ''),
      ward            text NOT NULL CHECK (btrim(ward) <> ''),
      province        text NOT NULL CHECK (btrim(province) <> ''),
      phone           text,
      status          text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','inactive','closed')),
      created_at      timestamptz NOT NULL DEFAULT now(),
      updated_at      timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE rooms (
      id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      cinema_id    uuid NOT NULL REFERENCES cinemas ON DELETE RESTRICT,
      code         text NOT NULL CHECK (code = upper(btrim(code)) AND code <> ''),
      name         text NOT NULL CHECK (btrim(name) <> ''),
      experiences  text[] NOT NULL DEFAULT '{STANDARD}',
      supports_3d  boolean NOT NULL DEFAULT false,
      status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','inactive','closed')),
      created_at   timestamptz NOT NULL DEFAULT now(),
      updated_at   timestamptz NOT NULL DEFAULT now(),
      UNIQUE (id, cinema_id),
      CHECK (array_ndims(experiences) = 1 AND cardinality(experiences) > 0
             AND catalog_distinct_values(experiences)
             AND experiences <@ ARRAY['STANDARD','IMAX','4DX','SCREENX'])
    );
    CREATE UNIQUE INDEX rooms_open_code_idx ON rooms (cinema_id, code) WHERE status <> 'closed';
    CREATE INDEX rooms_cinema_status_idx ON rooms (cinema_id, status);

    CREATE TABLE room_layouts (
      id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      room_id       uuid NOT NULL REFERENCES rooms ON DELETE RESTRICT,
      version       integer NOT NULL CHECK (version > 0),
      grid_rows     smallint NOT NULL CHECK (grid_rows > 0),
      grid_cols     smallint NOT NULL CHECK (grid_cols > 0),
      status        text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','retired')),
      published_at  timestamptz,
      created_at    timestamptz NOT NULL DEFAULT now(),
      updated_at    timestamptz NOT NULL DEFAULT now(),
      UNIQUE (id, room_id),
      UNIQUE (room_id, version),
      CHECK ((status = 'draft') = (published_at IS NULL))
    );
    CREATE UNIQUE INDEX room_layouts_draft_idx ON room_layouts (room_id) WHERE status = 'draft';
    CREATE UNIQUE INDEX room_layouts_published_idx ON room_layouts (room_id) WHERE status = 'published';

    CREATE TABLE seat_types (
      code           text PRIMARY KEY CHECK (code ~ '^[A-Z][A-Z0-9_]*$'),
      name           text NOT NULL CHECK (btrim(name) <> ''),
      width          smallint NOT NULL CHECK (width BETWEEN 1 AND 4),
      max_occupancy  smallint NOT NULL CHECK (max_occupancy BETWEEN 1 AND 4),
      created_at     timestamptz NOT NULL DEFAULT now(),
      updated_at     timestamptz NOT NULL DEFAULT now()
    );
    INSERT INTO seat_types (code, name, width, max_occupancy) VALUES
      ('STANDARD', 'Ghế thường', 1, 1),
      ('VIP', 'Ghế VIP', 1, 1),
      ('COUPLE', 'Ghế đôi', 2, 2);

    CREATE TABLE seats (
      id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      layout_id       uuid NOT NULL REFERENCES room_layouts ON DELETE RESTRICT,
      seat_type_code  text NOT NULL REFERENCES seat_types ON DELETE RESTRICT,
      x               smallint NOT NULL CHECK (x >= 0),
      y               smallint NOT NULL CHECK (y >= 0),
      row_label       text NOT NULL CHECK (row_label ~ '^[A-Z]+$'),
      column_number   smallint NOT NULL CHECK (column_number > 0),
      status          text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
      created_at      timestamptz NOT NULL DEFAULT now(),
      updated_at      timestamptz NOT NULL DEFAULT now(),
      UNIQUE (layout_id, y, x),
      UNIQUE (layout_id, row_label, column_number)
    );
    CREATE INDEX seats_type_idx ON seats (seat_type_code);

    CREATE TABLE combos (
      id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      code         text NOT NULL UNIQUE CHECK (code = upper(btrim(code)) AND code <> ''),
      name         text NOT NULL CHECK (btrim(name) <> ''),
      description  text,
      image_url    text,
      price        integer NOT NULL CHECK (price >= 0),
      status       text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
      created_at   timestamptz NOT NULL DEFAULT now(),
      updated_at   timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE cinema_combos (
      cinema_id       uuid NOT NULL REFERENCES cinemas ON DELETE RESTRICT,
      combo_id        uuid NOT NULL REFERENCES combos ON DELETE RESTRICT,
      active          boolean NOT NULL DEFAULT true,
      price_override  integer CHECK (price_override >= 0),
      created_at      timestamptz NOT NULL DEFAULT now(),
      updated_at      timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (cinema_id, combo_id)
    );
    CREATE INDEX cinema_combos_combo_idx ON cinema_combos (combo_id);
  `);
}

export async function down(knex: Knex) {
  await knex.raw(`
    DROP TABLE cinema_combos, combos, seats, seat_types, room_layouts, rooms, cinemas;
    DROP FUNCTION catalog_distinct_values(anyarray);
  `);
}
