import type { EvalTopic } from '../harness/types';
import { booking } from './booking.cases';
import { cancellation } from './cancellation.cases';
import { cinemas } from './cinemas.cases';
import { doubt } from './doubt.cases';
import { nowShowing } from './now-showing.cases';
import { offTopic } from './off-topic.cases';
import { pickMovie } from './pick-movie.cases';
import { prices } from './prices.cases';
import { showtimes } from './showtimes.cases';
import { titleSearch } from './title-search.cases';
import { tone } from './tone.cases';
import { typing } from './typing.cases';

export const TOPICS: EvalTopic[] = [
  nowShowing,
  titleSearch,
  pickMovie,
  showtimes,
  cinemas,
  prices,
  booking,
  cancellation,
  doubt,
  tone,
  typing,
  offTopic,
];
