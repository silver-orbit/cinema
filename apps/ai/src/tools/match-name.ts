import Fuse from 'fuse.js';

const NEAR_MISS = { threshold: 0.3, keys: ['names'] };

/** The catalog search is accent-sensitive, so names are matched here. Falls back to near misses. */
export function matchName<T>(items: T[], name: string, namesOf: (item: T) => string[]): T[] {
  const wanted = dropArticle(toWords(name));
  if (!wanted) return [];
  const entries = items.map((item) => ({
    item,
    names: namesOf(item).map(toWords).map(dropArticle),
  }));
  const startsWithName = entries.filter(({ names }) =>
    names.some((candidate) => `${candidate} `.startsWith(`${wanted} `)),
  );
  if (startsWithName.length > 0) return startsWithName.map(({ item }) => item);

  return new Fuse(entries, NEAR_MISS).search(wanted).map(({ item: entry }) => entry.item);
}

const PLACE_WORDS = 'cva rap cinema o tai tp thanh pho city tinh'.split(' ');

/** `rạp Cinova SG` becomes `sg`: a word that every cinema shares would match all of them. */
export function toPlaceName(place: string, sharedNames: string[]): string {
  const [first = '', ...others] = sharedNames.map(toWords);
  const shared = others.length > 0 ? first.split(' ').filter(isIn(others)) : [];
  const own = toWords(place)
    .split(' ')
    .filter((word) => !PLACE_WORDS.includes(word) && !shared.includes(word));
  return own.every((word) => word.length === 1) ? own.join('') : own.join(' ');
}

function isIn(names: string[]) {
  return (word: string) => names.every((name) => name.split(' ').includes(word));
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

/** `The Avengers` is a way to say `Avengers: Endgame`. */
function dropArticle(words: string): string {
  return words.replace(/^the (?=.)/, '');
}

export function containsWords(text: string, words: string): boolean {
  const wanted = toWords(words);
  return wanted !== '' && ` ${toWords(text)} `.includes(` ${wanted} `);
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
