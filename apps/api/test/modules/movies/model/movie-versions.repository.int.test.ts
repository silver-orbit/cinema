import { MovieVersionsRepository } from '@/modules/movies/model/movie-versions.repository';
import { useTestDb } from '@test/support/database';
import { createCatalogFixture } from '@test/support/factories/catalog';
import { expect, it } from 'vitest';

const { db } = useTestDb();

it('reads the version and rechecks subtitle changes in the caller transaction', async () => {
  const { movieId, versionId } = await createCatalogFixture(db);
  const versions = new MovieVersionsRepository(db);
  expect(await versions.findById(versionId)).toMatchObject({
    movieId,
    audioLanguageCode: 'en',
    subtitleLanguageCode: null,
    dimension: '2D',
    experience: 'STANDARD',
  });
  await db.transaction(async (trx) => {
    expect((await versions.with(trx).lockById(versionId, 'share'))?.movieId).toBe(movieId);
    await expect(
      db('movie_versions').where({ id: versionId }).forUpdate().noWait(),
    ).rejects.toMatchObject({ code: '55P03' });
    await trx('movie_versions').where({ id: versionId }).update({ subtitle_language_code: 'vi' });
    expect((await versions.with(trx).findById(versionId))?.subtitleLanguageCode).toBe('vi');
  });
});
