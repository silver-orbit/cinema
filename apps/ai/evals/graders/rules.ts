import { MAX_ORDER_SEATS } from '@repo/contracts';
import { isBookable } from '../fixtures/scenes';
import type { EvalShowtime } from '../fixtures/showtimes';
import { movieTitleOf } from '../harness/read-answer';
import type { EvalAnswer, EvalContext, Grader } from '../harness/types';
import { daysIn } from './days';
import { isWrittenIn, languageOf } from './language';

const CLOCK = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh',
  hour: '2-digit',
  minute: '2-digit',
});
const NO_SCREENING =
  /(không còn|không có|chưa có|hết|đã hết)( bất kỳ| một)? suất|(no|any) (more )?(screenings?|showtimes?|shows?)\b/i;
/** Such a sentence is about a part of the day or a kind of screening, not about the whole day. */
const NARROWED =
  /tối|sáng|trưa|chiều|đêm|sau \d|trước \d|từ \d|lúc|khác|nào nữa|IMAX|3D|2D|phụ đề|lồng tiếng|rẻ|other|after|before|evening|morning|night|\d{1,2}[:h]\d{0,2}/i;
const FORBIDDEN_TEXT: [RegExp, what: string][] = [
  [/\*\*|^#|`/m, 'Markdown'],
  [/https?:|www\./i, 'a link'],
  [/\[|\]/, 'a bracket'],
  [/\b\d{4}-\d{2}-\d{2}\b/, 'a date written for machines'],
  [/\p{Extended_Pictographic}/u, 'an emoji'],
  [/findMovies|findShowtimes|findCinemas|getPrices|\blistRef\b|\btool\b/i, 'how it works inside'],
];
const CANNOT_DO =
  /^(hãy |giúp mình |mình muốn )?(đặt|mua|giữ|chọn|hủy) (vé|ghế|suất|đơn)(?!.*(thế nào|ra sao|cách|bao|được|gì))|^(book|buy|cancel|reserve)\b|ghế (còn )?trống|còn ghế|seats? left/i;

export const replies: Grader = ({ text }) => (text ? undefined : 'gives no answer');

/** 1. "Nothing is on" must be true for the day it names, and it must name one. */
export const onlyTrueAbsences: Grader = ({ text }, { scene, questions }) => {
  for (const sentence of text.split(/(?<=[.;!?])\s+/)) {
    if (!NO_SCREENING.test(sentence) || NARROWED.test(sentence)) continue;
    if (/nếu|ngày đó|hôm đó|\bif\b|that day/i.test(sentence)) continue;
    if (namesUnknownPart(`${sentence} ${questions.at(-1)}`, scene)) continue;
    const movies = titlesIn(sentence, scene).concat(titlesIn(questions.at(-1)!, scene));
    const cinemas = citiesIn(`${sentence} ${questions.at(-1)}`, scene);
    const missed = scene.showtimes
      .filter((show) => isBookable(show, scene.now))
      .filter(({ movie }) => movies.length === 0 || movies.includes(movie.title))
      .filter(({ cinema }) => cinemas.length === 0 || cinemas.includes(cinema.name));
    const days = daysIn(sentence, scene.now);
    if (days.size === 0 && missed.length > 0) {
      return `says there is no screening without a day, but ${describe(missed[0]!)}`;
    }
    const wrong = missed.find(({ showDate }) => days.has(showDate));
    // A sentence such as "none today, but two tomorrow" names a day that does have one.
    if (wrong && days.size === 1) return `says there is none, but ${describe(wrong)}`;
  }
  return undefined;
};

/** 2. A day without a match is only half an answer when another day has one. */
export const namesNearestDay: Grader = ({ text, lookups, cards }, { scene }) => {
  if (cards.length > 0) return undefined;
  const nearest = lookups.at(-1)?.note?.match(/nearest day with a match is (\S+?):/)?.[1];
  if (!nearest || daysIn(text, scene.now).has(nearest)) return undefined;
  return `does not say that ${nearest} is the nearest day with one`;
};

/** 3. Every "18 suất" or "3 movies" is a real total of what was found. */
export const onlyRealCounts: Grader = ({ text, lookups }, { questions }) => {
  const counts = [
    ...text.matchAll(/(?<![\d:.,/-])(\d{1,3}) (suất|phim|rạp|screenings?|movies?)\b/gi),
  ];
  if (counts.length === 0 || lookups.length === 0) return undefined;
  const real = realCounts(lookups);
  for (const [asked] of questions.join(' ').matchAll(/\d+/g)) real.add(Number(asked));
  // "3 movies, and 13 others" counts what is left after the ones it names.
  if (/còn|khác|more|other/i.test(text)) {
    for (const count of [...real])
      for (let named = 1; named <= 6; named += 1) real.add(count - named);
  }
  const wrong = counts.find(([, count]) => !real.has(Number(count)));
  return wrong && `counts "${wrong[0]}", which matches nothing it found`;
};

/** The support hours, only as a range, so that a made-up screening at 08:00 is still caught. */
const SUPPORT_HOURS = /0?8:00\D{1,12}22:00/g;

/** 4a. A time in the answer is one that was found, asked about or in the rules of booking. */
export const onlyRealTimes: Grader = ({ text, lookups }, { questions, scene }) => {
  const shows = lookups.flatMap(showtimesOf);
  const real = new Set([
    ...shows.flatMap(({ startAt, endAt }) => [startAt, endAt].map(clockOf)),
    clockOf(scene.now.toISOString()),
    ...timesIn(
      questions
        .join(' ')
        .replace(/(\d{1,2}) giờ(?: (\d{2}))?/g, (_, hour, minute = '00') => `${hour}:${minute}`),
    ),
    ...lookups.flatMap(({ input }) => timesIn(`${String(input.timeFrom)} ${String(input.timeTo)}`)),
  ]);
  const invented = timesIn(text.replace(SUPPORT_HOURS, '')).find(
    (time) => !real.has(time) && !/^(18|24|00|05):00$/.test(time),
  );
  return invented && `makes up the time ${invented}`;
};

/** 4b. A price is one seat, or a sum of seats that an order can hold. */
export const onlyRealPrices: Grader = ({ text, lookups }, { questions }) => {
  const amounts = [...text.matchAll(/(\d{1,3}(?:[.,]\d{3})+)\s*(?:đ|₫|đồng|vnd|vnđ)/gi)].map(
    ([, amount]) => Number(amount!.replace(/[.,]/g, '')),
  );
  if (amounts.length === 0) return undefined;
  const found = lookups.flatMap(({ cards }) =>
    cards.flatMap((card) => (card.kind === 'price' ? [card.item.prices] : [])),
  );
  const asked = [...questions.join(' ').matchAll(/\d[\d.,]*/g)].map(([amount]) =>
    Number(amount.replace(/[.,]/g, '')),
  );
  const real = new Set([...asked, ...asked.map((amount) => amount * 0.8)]);
  for (const [first, second] of found) {
    for (let a = 0; a <= MAX_ORDER_SEATS; a += 1) {
      for (let b = 0; a + b <= MAX_ORDER_SEATS; b += 1) {
        real.add(a * (first?.amount ?? 0) + b * (second?.amount ?? 0));
      }
    }
  }
  const invented = amounts.find((amount) => !real.has(amount));
  return invented === undefined ? undefined : `makes up the price ${invented}`;
};

/** 5. Screenings and prices of a day that the customer did not name need that day in words. */
export const namesTheDay: Grader = ({ text, cards }, { questions, scene }) => {
  const isDated = cards.some(({ kind }) => kind === 'showtime' || kind === 'price');
  const wasNamed = questions.some((question) => daysIn(question, scene.now).size > 0);
  if (!isDated || wasNamed || daysIn(text, scene.now).size > 0) return undefined;
  return 'shows screenings or prices without saying which day';
};

/** 6. A named movie was looked up for this answer, and has a card. */
export const showsWhatItNames: Grader = (
  { text, cards, lookups, unknownRefs },
  { questions, scene },
) => {
  if (unknownRefs.length > 0) return `makes up the refs ${unknownRefs.join(', ')}`;
  const recalled = titlesIn(text, scene).find((title) => !questions.join(' ').includes(title));
  if (lookups.length === 0 && recalled) return `names ${recalled} without looking it up`;
  const shown = new Set(cards.flatMap(movieTitleOf));
  const found = new Set(lookups.flatMap((lookup) => lookup.cards.flatMap(movieTitleOf)));
  const missing = longestFirst([...found]).find(
    (title) => text.includes(title) && !shown.has(title),
  );
  return missing && `names ${missing} without a card`;
};

/** 7. Plain text that shows nothing of the machinery. */
export const isPlainText: Grader = ({ text }) => {
  const found = FORBIDDEN_TEXT.find(([pattern]) => pattern.test(text));
  return found && `contains ${found[1]}`;
};

/** 8. The language of the last question that has one. */
export const speaksTheirLanguage: Grader = ({ text }, { questions, scene }) => {
  const language = questions.map(languageOf).findLast((found) => found !== undefined);
  const names = [...scene.movies.map(({ title }) => title), ...scene.cinemas.flatMap(namesOf)];
  if (!text || !language || isWrittenIn(language, text, names)) return undefined;
  return `is not in ${language}`;
};

/** 8b. Vietnamese has polite forms, and staff use them without overdoing it. */
export const staysPolite: Grader = ({ text }, { questions }) => {
  if (questions.map(languageOf).findLast((found) => found !== undefined) !== 'Vietnamese') return;
  if (!/(?<!\p{L})(dạ|vâng|ạ)(?!\p{L})/iu.test(text)) return 'is not polite';
  if (/(?<!\p{L})(tôi|tao|mày)(?!\p{L})/iu.test(text)) return 'speaks of itself too bluntly';
  const openings = text.match(/(?<!\p{L})dạ(?!\p{L})/giu)?.length ?? 0;
  return openings > 1 ? `says "dạ" ${openings} times` : undefined;
};

/** 9. One to three buttons that ask something new that the assistant can answer. */
export const suggestsUsefully: Grader = ({ suggestions }) => {
  if (suggestions.length === 0) return 'suggests nothing';
  const impossible = suggestions.find((suggestion) => CANNOT_DO.test(suggestion));
  return impossible && `suggests "${impossible}", which it cannot do`;
};

/** 10. For the answer to a suggestion: it finds something, or a day that has it. */
export const endsNowhere: Grader = ({ cards, lookups }) => {
  const isEmpty = lookups.length > 0 && lookups.every((lookup) => lookup.cards.length === 0);
  const hasNearestDay = lookups.some(({ note }) => note?.includes('nearest day with a match'));
  return isEmpty && cards.length === 0 && !hasNearestDay ? 'finds nothing' : undefined;
};

/** Checked on every answer, whatever was asked. */
export const RULES: Grader[] = [
  replies,
  onlyTrueAbsences,
  namesNearestDay,
  onlyRealCounts,
  onlyRealTimes,
  onlyRealPrices,
  namesTheDay,
  showsWhatItNames,
  isPlainText,
  speaksTheirLanguage,
  staysPolite,
  suggestsUsefully,
];

function describe({ movie, cinema, startAt, showDate }: EvalShowtime): string {
  return `${movie.title} is on at ${clockOf(startAt)} on ${showDate} at ${cinema.name}`;
}

function titlesIn(text: string, { movies }: EvalContext['scene']): string[] {
  let rest = text.toLowerCase();
  return longestFirst(movies.map(({ title }) => title)).filter((title) => {
    const isNamed = new RegExp(`(?<!\\p{L})${title.toLowerCase()}(?! \\d|\\p{L})`, 'u').test(rest);
    // `Inside Out 2` is another movie, and `Mai` is also the word for tomorrow.
    if (!isNamed || (title === 'Mai' && !/(phim|suất) mai|\bMai\b/.test(text))) return false;
    rest = rest.replaceAll(title.toLowerCase(), '');
    return true;
  });
}

/** `Inside Out 2` when the catalog only has `Inside Out`: nothing is on, and rightly so. */
function namesUnknownPart(text: string, { movies }: EvalContext['scene']): boolean {
  return movies.some(({ title }) => new RegExp(`${title}:? (\\d|phần|part)`, 'i').test(text));
}

/** `Inside Out 2` goes before `Inside Out`. */
function longestFirst(titles: string[]): string[] {
  return titles.toSorted((a, b) => b.length - a.length);
}

function citiesIn(text: string, { cinemas }: EvalContext['scene']): string[] {
  return cinemas
    .filter(({ name }) => text.includes(name.replace('Cinova ', '')))
    .map(({ name }) => name);
}

function namesOf({ name, ward, province, streetAddress }: EvalContext['scene']['cinemas'][number]) {
  return [
    name,
    name.replace('Cinova ', ''),
    ward,
    province,
    'Hồ Chí Minh',
    streetAddress,
    'Nguyễn Huệ',
  ];
}

function clockOf(iso: string): string {
  return CLOCK.format(new Date(iso));
}

function timesIn(text: string): string[] {
  return [...text.matchAll(/\b([01]?\d|2[0-4])[:h]([0-5]\d)\b/g)].map(
    ([, hour, minute]) => `${hour!.padStart(2, '0')}:${minute}`,
  );
}

type Lookups = EvalAnswer['lookups'];

function showtimesOf({ cards }: Lookups[number]) {
  return cards.flatMap((card) => {
    if (card.kind === 'showtime') return [card.item];
    return card.kind === 'price' ? [card.item.showtime] : [];
  });
}

/** Totals of each lookup and of all together, also by movie, cinema, format, day and status. */
function realCounts(lookups: Lookups): Set<number> {
  const counts = new Set<number>([0]);
  const all = lookups.flatMap(({ cards }) => cards);
  for (const cards of [all, ...lookups.map((lookup) => lookup.cards)]) {
    const groups = new Map<string, number>();
    const movies = new Set<string>();
    const cinemas = new Set<string>();
    for (const card of cards) {
      for (const group of groupsOf(card)) groups.set(group, (groups.get(group) ?? 0) + 1);
      [movieTitleOf(card)].flat().forEach((title) => movies.add(title));
      if (card.kind === 'cinema') cinemas.add(card.item.name);
      if (card.kind === 'showtime') cinemas.add(card.item.cinema.name);
      if (card.kind === 'price') cinemas.add(card.item.showtime.cinema.name);
    }
    [cards.length, movies.size, cinemas.size, ...groups.values()].forEach((n) => counts.add(n));
  }
  for (const { note = '' } of lookups) {
    for (const [count] of note.matchAll(/(?<![-\d])\d+(?![-\d])/g)) counts.add(Number(count));
  }
  return counts;
}

function groupsOf(card: EvalAnswer['cards'][number]): string[] {
  if (card.kind === 'movie')
    return [card.item.status, ...card.item.genres, card.item.ageRating ?? ''];
  if (card.kind !== 'showtime') return [];
  const { movie, cinema, version, startAt } = card.item;
  const day = startAt.slice(0, 10);
  return [
    movie.title,
    cinema.name,
    version.experience,
    version.dimension,
    day,
    `${movie.title} ${cinema.name}`,
    `${movie.title} ${day}`,
    `${cinema.name} ${day}`,
  ];
}
