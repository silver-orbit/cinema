import Fuse from 'fuse.js';

const NEAR_MISS = { threshold: 0.3, keys: ['names'] };

/** The catalog search is accent-sensitive, so names are matched here. Falls back to near misses. */
export function matchName<T>(items: T[], name: string, namesOf: (item: T) => string[]): T[] {
  const wanted = toWords(name);
  if (!wanted) return [];
  const entries = items.map((item) => ({ item, names: namesOf(item).map(toWords) }));
  const startsWithName = entries.filter(({ names }) =>
    names.some((candidate) => `${candidate} `.startsWith(`${wanted} `)),
  );
  if (startsWithName.length > 0) return startsWithName.map(({ item }) => item);

  return new Fuse(entries, NEAR_MISS).search(wanted).map(({ item: entry }) => entry.item);
}

/** People write `HCM`, `SG` or `TPHCM` for a city, which no spelling check can match. */
export function matchInitials<T>(items: T[], name: string, namesOf: (item: T) => string[]): T[] {
  const wanted = toWords(name).replace(/^tp ?/, '');
  if (!/^[a-z]{2,4}$/.test(wanted)) return [];
  return items.filter((item) => namesOf(item).some((full) => initialsOf(full).endsWith(wanted)));
}

function initialsOf(name: string): string {
  return toWords(name)
    .split(' ')
    .map((word) => word[0])
    .join('');
}

/** `TP. Đà Nẵng` becomes `tp da nang`. */
function toWords(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
