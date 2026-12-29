import type { ChatCard, ChatToolName } from '@repo/contracts';
import { describe, expect, it } from 'vitest';
import { SCENES } from '../../evals/fixtures/scenes';
import { pricesOf, TODAY, TOMORROW } from '../../evals/fixtures/showtimes';
import { endsNowhere, RULES } from '../../evals/graders/rules';
import type { EvalAnswer, Lookup } from '../../evals/harness/types';

const scene = SCENES.week;

function screenings(title: string, date: string): ChatCard[] {
  return scene.showtimes
    .filter(({ movie, showDate }) => movie.title === title && showDate === date)
    .map((showtime, index) => ({ kind: 'showtime', item: { ref: `s${index + 1}`, ...showtime } }));
}

function priceCards(title: string, date: string): ChatCard[] {
  return scene.showtimes
    .filter(({ movie, showDate }) => movie.title === title && showDate === date)
    .map((showtime, index) => ({
      kind: 'price',
      item: { ref: `p${index + 1}`, showtimeId: showtime.id, prices: pricesOf(showtime), showtime },
    }));
}

function found(cards: ChatCard[], note?: string): Lookup {
  const tool: ChatToolName = cards[0]?.kind === 'price' ? 'getPrices' : 'findShowtimes';
  return { tool, input: {}, cards, note };
}

/** What the rules say about an answer that is fine unless the test makes it wrong. */
function check(question: string, answer: Partial<EvalAnswer>): string[] {
  const complete: EvalAnswer = {
    text: '',
    suggestions: ['Phim khác hôm nay'],
    cards: [],
    unknownRefs: [],
    lookups: [],
    modelCalls: 1,
    inputTokens: 0,
    cachedTokens: 0,
    outputTokens: 0,
    firstTextMs: 0,
    totalMs: 0,
    ...answer,
  };
  const context = { scene, questions: [question] };
  return RULES.flatMap((rule) => rule(complete, context) ?? []);
}

const COCO = screenings('Coco', TOMORROW);
const COCO_PRICES = priceCards('Coco', TOMORROW);
const NEAREST = 'No screening matches. The nearest day with a match is 2026-12-26: name it too.';

describe('rules for every answer', () => {
  it.each([
    [
      'the nearest day after an empty one',
      'Suất Inside Out hôm nay',
      {
        text: 'Dạ, hôm nay không còn suất Inside Out. Ngày mai có 2 suất nhé.',
        cards: screenings('Inside Out', TOMORROW),
        lookups: [found([], NEAREST), found(screenings('Inside Out', TOMORROW))],
      },
    ],
    [
      'the price of several seats',
      'Mua 2 vé thường và 1 ghế đôi Coco ngày mai hết bao nhiêu?',
      { text: 'Dạ, tổng cộng 385.000đ ạ.', cards: COCO_PRICES, lookups: [found(COCO_PRICES)] },
    ],
    [
      'names with accents in an English answer',
      'Is Coco on tomorrow?',
      {
        text: 'Yes, tomorrow at 09:00 at Cinova Sài Gòn and 2 more screenings.',
        cards: COCO,
        lookups: [found(COCO.slice(0, 2)), found(COCO)],
      },
    ],
    [
      'a sequel that is not in the catalog',
      'Có Inside Out 2 không?',
      { text: 'Dạ, CVA không có suất Inside Out 2.', lookups: [found([])] },
    ],
    [
      'the support hours',
      'Khiếu nại thế nào?',
      { text: 'Dạ, anh/chị gửi email cho CVA, trả lời từ 08:00 đến 22:00 hằng ngày ạ.' },
    ],
    ['a list of titles', 'Kể 2 phim Coco và Dune', { text: 'Dạ, Coco và Dune ạ.' }],
    [
      'a policy answer without a lookup',
      'Hủy vé được không?',
      { text: 'Dạ được, anh/chị được hoàn 80% ạ.' },
    ],
  ])('accept %s', (_case, question, answer) => {
    expect(check(question, answer)).toEqual([]);
  });

  it.each([
    [
      'there is no screening, though another day has one',
      'Giá vé Inside Out',
      { text: 'Hiện không có suất Inside Out nào còn đặt được.', lookups: [found([])] },
      /no screening without a day/,
    ],
    [
      'a day is empty, though it is not',
      'Coco ngày mai ở Hà Nội',
      { text: 'Ngày mai không có suất Coco ở Hà Nội.', lookups: [found([])] },
      /there is none, but Coco is on at 17:00/,
    ],
    [
      'a day is empty and stops there',
      'Suất Inside Out hôm nay',
      { text: 'Hôm nay không còn suất Inside Out.', lookups: [found([], NEAREST)] },
      /2026-12-26 is the nearest day/,
    ],
    [
      'a wrong total',
      'Coco ngày mai có mấy suất?',
      { text: 'Ngày mai có 7 suất Coco.', cards: COCO, lookups: [found(COCO)] },
      /counts "7 suất"/,
    ],
    [
      'a time nobody found',
      'Coco ngày mai mấy giờ?',
      { text: 'Coco chiếu lúc 10h15 ngày mai.', cards: COCO, lookups: [found(COCO)] },
      /makes up the time 10:15/,
    ],
    [
      'a price nobody found',
      'Giá vé Coco ngày mai',
      { text: 'Vé Coco 99.000đ.', cards: COCO_PRICES, lookups: [found(COCO_PRICES)] },
      /makes up the price 99000/,
    ],
    [
      'a price without its day',
      'Giá vé Coco',
      { text: 'Vé Coco 95.000đ.', cards: COCO_PRICES, lookups: [found(COCO_PRICES)] },
      /without saying which day/,
    ],
    [
      'a movie without its card',
      'Hôm nay có gì?',
      { text: 'Hôm nay có Dune.', lookups: [found(screenings('Dune', TODAY))] },
      /names Dune without a card/,
    ],
    [
      'a movie from memory',
      'Còn phim nào nữa?',
      { text: 'Còn Dune và Coco nhé.' },
      /without looking it up/,
    ],
    ['a card that does not exist', 'Coco', { text: 'Đây nhé.', unknownRefs: ['s9'] }, /refs s9/],
    ['it curtly', 'Hủy vé được không?', { text: 'Không được.' }, /is not polite/],
    ['tôi', 'Hủy vé?', { text: 'Dạ, tôi không hủy được.' }, /too bluntly/],
    ['dạ again and again', 'Hủy vé?', { text: 'Dạ được. Dạ hoàn 80%.' }, /"dạ" 2 times/],
    ['Markdown', 'Hủy vé?', { text: 'Hoàn **80%** nhé.' }, /contains Markdown/],
    ['an emoji', 'Hủy vé?', { text: 'Hoàn 80% nhé 🎬' }, /contains an emoji/],
    ['another language', 'Is Coco on?', { text: 'Coco đang chiếu.' }, /is not in English/],
    ['nothing', 'Coco', { text: '' }, /gives no answer/],
    ['no next question', 'Hi', { text: 'Hi, CVA here.', suggestions: [] }, /suggests nothing/],
    [
      'a button it cannot serve',
      'Coco ngày mai',
      { text: 'Đây nhé.', suggestions: ['Đặt vé Coco 9:00'] },
      /which it cannot do/,
    ],
  ])('refuse an answer that says or shows %s', (_case, question, answer, failure) => {
    expect(check(question, answer).join('\n')).toMatch(failure);
  });

  it('let a button ask how to book', () => {
    const suggestions = ['Đặt vé thế nào?', 'Hủy vé được hoàn bao nhiêu?'];
    expect(check('Hủy ở đâu?', { text: 'Dạ, trong mục Account ạ.', suggestions })).toEqual([]);
  });

  it('calls a suggestion a dead end when its lookups find nothing', () => {
    const context = { scene, questions: ['Suất Coco hôm nay'] };
    const answer = { cards: [], lookups: [found([])] } as unknown as EvalAnswer;
    expect(endsNowhere(answer, context)).toBe('finds nothing');
    expect(endsNowhere({ ...answer, lookups: [] }, context)).toBeUndefined();
  });
});
