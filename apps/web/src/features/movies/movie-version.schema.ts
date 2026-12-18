import { DIMENSIONS, EXPERIENCES } from '@repo/contracts';
import { z } from 'zod';
import type { MovieVersion, UpdateMovieVersionRequest } from '@/api/generated/model';

const languageCode = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z]{2}$/, 'Two-letter ISO 639-1 code, e.g. vi, en');

export const movieVersionFormSchema = z.object({
  dimension: z.enum(DIMENSIONS),
  experience: z.enum(EXPERIENCES),
  audioLanguageCode: languageCode,
  /** Empty string means "no subtitles". */
  subtitleLanguageCode: z.union([z.literal(''), languageCode]),
  status: z.enum(['active', 'inactive']),
});

export type MovieVersionFormValues = z.infer<typeof movieVersionFormSchema>;

/** PATCH body: only the fields that differ from the original; '' subtitle sends null. */
export function diffMovieVersion(
  original: MovieVersion,
  values: MovieVersionFormValues,
): UpdateMovieVersionRequest {
  const patch: UpdateMovieVersionRequest = {};
  if (values.dimension !== original.dimension) patch.dimension = values.dimension;
  if (values.experience !== original.experience) patch.experience = values.experience;
  const audio = values.audioLanguageCode.trim().toLowerCase();
  if (audio !== original.audioLanguageCode) patch.audioLanguageCode = audio;
  const subtitle = values.subtitleLanguageCode.trim().toLowerCase();
  const nextSubtitle = subtitle === '' ? null : subtitle;
  if (nextSubtitle !== original.subtitleLanguageCode) {
    // The generated type omits null but the API accepts it as "remove subtitles".
    (patch as { subtitleLanguageCode?: string | null }).subtitleLanguageCode = nextSubtitle;
  }
  if (values.status !== original.status) patch.status = values.status;
  return patch;
}

export function sameVersionCombo(
  a: Pick<MovieVersion, 'dimension' | 'experience' | 'audioLanguageCode' | 'subtitleLanguageCode'>,
  b: { dimension: string; experience: string; audio: string; subtitle: string | null },
): boolean {
  return (
    a.dimension === b.dimension &&
    a.experience === b.experience &&
    a.audioLanguageCode === b.audio &&
    a.subtitleLanguageCode === b.subtitle
  );
}
