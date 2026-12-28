import { expect, it } from 'vitest';
import * as migration from '@/db/migrations/20261225000000_rename_sci_fi_genre';
import { useTestDb } from '@test/support/database';

const { db } = useTestDb();

it('renames the genre and leaves other movies alone', async () => {
  await db('movies').insert([
    { title: 'Inception', slug: 'inception', genres: ['Action', 'Science Fiction', 'Crime'] },
    { title: 'Coco', slug: 'coco', genres: ['Animation', 'Family'] },
    { title: 'Dune', slug: 'dune', genres: ['Sci-Fi'] },
  ]);

  await db.transaction(migration.up);

  expect(await db('movies').orderBy('slug').pluck('genres')).toEqual([
    ['Animation', 'Family'],
    ['Sci-Fi'],
    ['Action', 'Sci-Fi', 'Crime'],
  ]);
});
