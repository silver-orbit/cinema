import type { ChatCard, ChatMovie } from '@repo/contracts';
import { showDateOf } from '@/tools/show-date';
import { isBookable } from '../fixtures/scenes';
import type { EvalAnswer, Grader } from '../harness/types';

type Rule = Partial<{
  city: string;
  date: string;
  /** Earliest start in Vietnam, `HH:MM`. */
  from: string;
  title: string;
  experience: string;
}>;
type ShowtimeCard = Extract<ChatCard, { kind: 'showtime' }>['item'];

const CLOCK = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh',
  hour: '2-digit',
  minute: '2-digit',
});

/** At least one screening is shown and every shown screening follows the rule. */
export function everyShowtime(rule: Rule): Grader {
  return ({ cards }) => {
    const showtimes = showtimesIn(cards);
    if (showtimes.length === 0) return 'shows no screening';
    const wrong = showtimes.find((showtime) => !follows(showtime, rule));
    return wrong && `shows a wrong screening: ${wrong.movie.title} at ${wrong.cinema.name}`;
  };
}

/** Every bookable screening that follows the rule is shown. */
export function showsShowtimes(rule: Rule): Grader {
  return ({ cards }, { scene }) => {
    const shown = new Set(showtimesIn(cards).map(({ id }) => id));
    const missing = scene.showtimes.find(
      (showtime) =>
        isBookable(showtime, scene.now) && follows(showtime, rule) && !shown.has(showtime.id),
    );
    return missing && `misses ${missing.movie.title} at ${missing.cinema.name}`;
  };
}

function follows(showtime: Omit<ShowtimeCard, 'ref'>, rule: Rule): boolean {
  return (
    showtime.cinema.name.includes(rule.city ?? '') &&
    (!rule.date || showDateOf(showtime.startAt) === rule.date) &&
    CLOCK.format(new Date(showtime.startAt)) >= (rule.from ?? '') &&
    showtime.movie.title.includes(rule.title ?? '') &&
    (!rule.experience || showtime.version.experience === rule.experience)
  );
}

/** A movie also counts as shown when one of its screenings or prices is. */
export function showsMovie(...titles: string[]): Grader {
  return (answer, { scene }) => {
    const shown = moviesIn(answer, scene.movies).map(({ title }) => title);
    const missing = titles.find((title) => !shown.includes(title));
    return missing && `does not show ${missing}`;
  };
}

/** At least one movie is shown and every shown movie passes. */
export function everyMovie(label: string, test: (movie: ChatMovie) => boolean): Grader {
  return (answer, { scene }) => {
    const movies = moviesIn(answer, scene.movies);
    if (movies.length === 0) return 'shows no movie';
    const wrong = movies.find((movie) => !test(movie));
    return wrong && `shows ${wrong.title}, which is not ${label}`;
  };
}

export function showsCards(least: number, most = least): Grader {
  return ({ cards: { length } }) =>
    length < least || length > most ? `shows ${length} cards, not ${least} to ${most}` : undefined;
}

export const showsPrices: Grader = ({ cards }) =>
  cards.some(({ kind }) => kind === 'price') ? undefined : 'shows no price';

export const noCards: Grader = ({ cards }) =>
  cards.some(({ kind }) => kind !== 'cinema') ? 'shows cards nobody asked for' : undefined;

function showtimesIn(cards: ChatCard[]): ShowtimeCard[] {
  return cards.flatMap((card) => (card.kind === 'showtime' ? [card.item] : []));
}

function moviesIn({ cards }: EvalAnswer, movies: ChatMovie[]): ChatMovie[] {
  const ids = cards.flatMap((card) => {
    if (card.kind === 'movie') return card.item.id;
    if (card.kind === 'showtime') return card.item.movie.id;
    return card.kind === 'price' ? card.item.showtime.movie.id : [];
  });
  return movies.filter(({ id }) => ids.includes(id));
}
