const TIME_ZONE = 'Asia/Ho_Chi_Minh';

const currency = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });
const date = new Intl.DateTimeFormat('vi-VN', {
  timeZone: TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});
const time = new Intl.DateTimeFormat('vi-VN', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
const timeWithSeconds = new Intl.DateTimeFormat('vi-VN', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

/** Format VND currency, e.g. 95000 becomes "95.000 ₫". */
export const formatCurrency = (amount: number) => currency.format(amount);

/** Format ISO string or Date as "20/12/2026" in Vietnam time. */
export const formatDate = (value: string | Date) => date.format(new Date(value));

/** Format ISO string or Date as "19:30" in Vietnam time. */
export const formatTime = (value: string | Date) => time.format(new Date(value));

/** Format ISO string or Date as "20/12/2026 19:30:45" in Vietnam time. */
export const formatDateTime = (value: string | Date) => {
  const parsed = new Date(value);
  return `${date.format(parsed)} ${timeWithSeconds.format(parsed)}`;
};

/** Format ISO string or Date as "20/12/2026 19:30" in Vietnam time. */
export const formatDateMinute = (value: string | Date) =>
  `${formatDate(value)} ${formatTime(value)}`;

/** Extracts the 4-digit release year from an ISO date ("2026-06-15" becomes 2026). */
export function parseReleaseYear(releaseDate: string | null | undefined): number | null {
  if (!releaseDate) return null;
  const match = /^(\d{4})/.exec(releaseDate);
  return match ? Number(match[1]) : null;
}

/** Format movie runtime and release year, e.g. "145 min, 2026"; omits missing parts cleanly. */
export const formatMovieMeta = (
  durationMinutes: number | null | undefined,
  releaseYear: number | null | undefined,
) => {
  const parts: string[] = [];
  if (durationMinutes != null && durationMinutes > 0) parts.push(`${durationMinutes} min`);
  if (releaseYear != null && !Number.isNaN(releaseYear)) parts.push(String(releaseYear));
  return parts.join(', ');
};

const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });

function languageName(code: string): string {
  try {
    return languageNames.of(code) ?? code.toUpperCase();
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
    `${languageName(version.audioLanguageCode)} audio`,
  ];
  if (version.subtitleLanguageCode) {
    parts.push(`${languageName(version.subtitleLanguageCode)} subtitles`);
  }
  return parts.join(', ');
}
