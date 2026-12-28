import { getAppLanguage, i18n, type AppLanguage } from '@/i18n';

export {
  formatCurrency,
  formatDate,
  formatDateMinute,
  formatDateTime,
  formatTime,
  parseReleaseYear,
} from './format-core';

/** Format movie runtime and release year, e.g. "145 min, 2026"; omits missing parts cleanly. */
export const formatMovieMeta = (
  durationMinutes: number | null | undefined,
  releaseYear: number | null | undefined,
) => {
  const parts: string[] = [];
  if (durationMinutes != null && durationMinutes > 0) {
    parts.push(i18n.t('{{minutes}} min', { ns: 'common', minutes: durationMinutes }));
  }
  if (releaseYear != null && !Number.isNaN(releaseYear)) parts.push(String(releaseYear));
  return parts.join(', ');
};

const languageNamesByLocale: Record<AppLanguage, Intl.DisplayNames> = {
  vi: new Intl.DisplayNames(['vi'], { type: 'language' }),
  en: new Intl.DisplayNames(['en'], { type: 'language' }),
};

function languageName(code: string): string {
  try {
    return languageNamesByLocale[getAppLanguage()].of(code) ?? code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
}

/** Screening version/format, e.g. "2D, IMAX, English audio, Vietnamese subtitles". */
export function formatScreeningVersion(version: {
  dimension: string;
  experience: string;
  audioLanguageCode: string;
  subtitleLanguageCode?: string | null;
}): string {
  const parts = [
    version.dimension,
    version.experience,
    i18n.t('{{language}} audio', {
      ns: 'common',
      language: languageName(version.audioLanguageCode),
    }),
  ];
  if (version.subtitleLanguageCode) {
    parts.push(
      i18n.t('{{language}} subtitles', {
        ns: 'common',
        language: languageName(version.subtitleLanguageCode),
      }),
    );
  }
  return parts.join(', ');
}
