import type { Knex } from 'knex';

export async function up(knex: Knex) {
  // The extension is database-wide. Concurrent test schemas must share one installation.
  await knex.raw(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT FROM pg_extension WHERE extname = 'btree_gist') THEN
        PERFORM pg_advisory_xact_lock(hashtext('cinema.btree_gist'));
        IF NOT EXISTS (SELECT FROM pg_extension WHERE extname = 'btree_gist') THEN
          IF NOT EXISTS (SELECT FROM pg_available_extensions WHERE name = 'btree_gist') THEN
            RAISE EXCEPTION 'Showtime migration requires the PostgreSQL btree_gist extension';
          END IF;
          CREATE SCHEMA IF NOT EXISTS extensions;
          CREATE EXTENSION btree_gist WITH SCHEMA extensions;
        END IF;
      END IF;
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE EXCEPTION 'Install btree_gist as a database administrator before migrating showtimes';
    END $$;
  `);

  await knex.raw(`
    CREATE TABLE movies (
      id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tmdb_id           integer UNIQUE CHECK (tmdb_id > 0),
      title             text NOT NULL CHECK (btrim(title) <> ''),
      slug              text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
      original_title    text,
      synopsis          text,
      duration_minutes  smallint CHECK (duration_minutes > 0),
      release_date      date,
      age_rating        text CHECK (btrim(age_rating) <> ''),
      poster_url        text CHECK (btrim(poster_url) <> ''),
      backdrop_url      text,
      trailer_url       text,
      genres            text[] NOT NULL DEFAULT '{}',
      director_names    text[] NOT NULL DEFAULT '{}',
      cast_names        text[] NOT NULL DEFAULT '{}',
      is_featured       boolean NOT NULL DEFAULT false,
      status            text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
      created_at        timestamptz NOT NULL DEFAULT now(),
      updated_at        timestamptz NOT NULL DEFAULT now(),
      CHECK (cardinality(genres) = 0 OR (array_ndims(genres) = 1
             AND catalog_distinct_values(genres) AND NOT ('' = ANY(genres)))),
      CHECK (status <> 'published' OR (duration_minutes IS NOT NULL AND release_date IS NOT NULL
             AND age_rating IS NOT NULL AND poster_url IS NOT NULL))
    );
    CREATE INDEX movies_genres_idx ON movies USING gin (genres);
    CREATE INDEX movies_catalog_idx ON movies (status, release_date, id);

    CREATE TABLE movie_versions (
      id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      movie_id                uuid NOT NULL REFERENCES movies ON DELETE RESTRICT,
      dimension               text NOT NULL CHECK (dimension IN ('2D','3D')),
      experience              text NOT NULL CHECK (experience IN ('STANDARD','IMAX','4DX','SCREENX')),
      audio_language_code     text NOT NULL CHECK (audio_language_code ~ '^[a-z]{2}$'),
      subtitle_language_code  text CHECK (subtitle_language_code ~ '^[a-z]{2}$'),
      status                  text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
      created_at              timestamptz NOT NULL DEFAULT now(),
      updated_at              timestamptz NOT NULL DEFAULT now(),
      UNIQUE (id, movie_id),
      UNIQUE NULLS NOT DISTINCT (movie_id, dimension, experience, audio_language_code, subtitle_language_code)
    );

    CREATE TABLE showtimes (
      id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      cinema_id         uuid NOT NULL REFERENCES cinemas ON DELETE RESTRICT,
      room_id           uuid NOT NULL,
      layout_id         uuid NOT NULL,
      movie_id          uuid NOT NULL REFERENCES movies ON DELETE RESTRICT,
      movie_version_id  uuid NOT NULL,
      start_at          timestamptz NOT NULL,
      show_date         date GENERATED ALWAYS AS
                          (((start_at AT TIME ZONE 'Asia/Ho_Chi_Minh') - interval '5 hours')::date) STORED,
      duration_minutes  smallint NOT NULL CHECK (duration_minutes > 0),
      preroll_minutes   smallint NOT NULL CHECK (preroll_minutes >= 0),
      end_at            timestamptz NOT NULL,
      blocked_until     timestamptz NOT NULL,
      sales_open_at     timestamptz,
      sales_close_at    timestamptz NOT NULL,
      status            text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','cancelled')),
      published_at      timestamptz,
      cancel_reason     text CHECK (btrim(cancel_reason) <> ''),
      cancel_note       text,
      cancelled_at      timestamptz,
      created_at        timestamptz NOT NULL DEFAULT now(),
      updated_at        timestamptz NOT NULL DEFAULT now(),
      FOREIGN KEY (room_id, cinema_id) REFERENCES rooms (id, cinema_id) ON DELETE RESTRICT,
      FOREIGN KEY (layout_id, room_id) REFERENCES room_layouts (id, room_id) ON DELETE RESTRICT,
      FOREIGN KEY (movie_version_id, movie_id) REFERENCES movie_versions (id, movie_id) ON DELETE RESTRICT,
      CONSTRAINT showtimes_end_time_check CHECK (
        end_at = start_at + make_interval(mins => preroll_minutes + duration_minutes)
      ),
      CHECK (start_at < end_at AND end_at <= blocked_until),
      CHECK (sales_close_at <= end_at),
      CHECK (sales_open_at < start_at AND sales_open_at < sales_close_at),
      CHECK (status <> 'draft' OR published_at IS NULL),
      CHECK (status <> 'published' OR (published_at IS NOT NULL AND sales_open_at IS NOT NULL)),
      CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL)),
      CHECK ((status = 'cancelled') = (cancel_reason IS NOT NULL)),
      CHECK (status = 'cancelled' OR cancel_note IS NULL),
      CONSTRAINT showtimes_room_overlap EXCLUDE USING gist
        (room_id WITH =, tstzrange(start_at, blocked_until, '[)') WITH &&)
        WHERE (status <> 'cancelled')
    );
    CREATE INDEX showtimes_cinema_date_idx ON showtimes (cinema_id, show_date, start_at);
    CREATE INDEX showtimes_movie_date_idx ON showtimes (movie_id, show_date, start_at);
    CREATE INDEX showtimes_room_start_idx ON showtimes (room_id, start_at);
    CREATE INDEX showtimes_version_idx ON showtimes (movie_version_id);
    CREATE INDEX showtimes_layout_idx ON showtimes (layout_id);

    CREATE TABLE price_lists (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      cinema_id   uuid REFERENCES cinemas ON DELETE RESTRICT,
      name        text NOT NULL CHECK (btrim(name) <> ''),
      valid_from  date NOT NULL,
      valid_to    date,
      active      boolean NOT NULL DEFAULT true,
      created_at  timestamptz NOT NULL DEFAULT now(),
      updated_at  timestamptz NOT NULL DEFAULT now(),
      CHECK (valid_to >= valid_from),
      CONSTRAINT price_lists_global_overlap EXCLUDE USING gist
        (daterange(valid_from, valid_to, '[]') WITH &&)
        WHERE (active AND cinema_id IS NULL),
      CONSTRAINT price_lists_cinema_overlap EXCLUDE USING gist
        (cinema_id WITH =, daterange(valid_from, valid_to, '[]') WITH &&)
        WHERE (active AND cinema_id IS NOT NULL)
    );

    CREATE TABLE seat_prices (
      price_list_id   uuid NOT NULL REFERENCES price_lists ON DELETE CASCADE,
      seat_type_code  text NOT NULL REFERENCES seat_types ON DELETE RESTRICT,
      amount          integer NOT NULL CHECK (amount >= 0),
      PRIMARY KEY (price_list_id, seat_type_code)
    );

    CREATE TABLE dimension_surcharges (
      price_list_id  uuid NOT NULL REFERENCES price_lists ON DELETE CASCADE,
      dimension      text NOT NULL CHECK (dimension IN ('2D','3D')),
      amount         integer NOT NULL CHECK (amount >= 0),
      PRIMARY KEY (price_list_id, dimension)
    );

    CREATE TABLE experience_surcharges (
      price_list_id  uuid NOT NULL REFERENCES price_lists ON DELETE CASCADE,
      experience     text NOT NULL CHECK (experience IN ('STANDARD','IMAX','4DX','SCREENX')),
      amount         integer NOT NULL CHECK (amount >= 0),
      PRIMARY KEY (price_list_id, experience)
    );

    CREATE TABLE weekday_surcharges (
      price_list_id  uuid NOT NULL REFERENCES price_lists ON DELETE CASCADE,
      weekday        smallint NOT NULL CHECK (weekday BETWEEN 1 AND 7),
      amount         integer NOT NULL CHECK (amount >= 0),
      PRIMARY KEY (price_list_id, weekday)
    );
  `);
}

export async function down(knex: Knex) {
  await knex.raw(`
    DROP TABLE weekday_surcharges, experience_surcharges, dimension_surcharges, seat_prices, price_lists;
    DROP TABLE showtimes, movie_versions, movies;
  `);
}
