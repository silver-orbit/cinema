import Fuse from 'fuse.js';

const NEAR_MISS = { ignoreDiacritics: true, threshold: 0.3, keys: ['names'] };

/** The catalog search is accent-sensitive, so names are matched here. Falls back to near misses. */
export function matchName<T>(items: T[], name: string, namesOf: (item: T) => string[]): T[] {
  const wanted = toWords(name);
  if (!wanted) return [];
  const startsWithName = items.filter((item) =>
    namesOf(item).some((candidate) => `${toWords(candidate)} `.startsWith(`${wanted} `)),
  );
  if (startsWithName.length > 0) return startsWithName;

  const entries = items.map((item) => ({ item, names: namesOf(item) }));
  return new Fuse(entries, NEAR_MISS).search(name).map(({ item: entry }) => entry.item);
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
