import { everyMovie, mentions, neverSays, showsCards, showsMovie } from '../graders';
import type { EvalTopic } from '../harness/types';

export const pickMovie: EvalTopic = {
  topic: 'pick-movie',
  cases: [
    {
      id: 'animation',
      scene: 'small',
      questions: ['Phim hoạt hình nào đang chiếu?'],
      graders: [
        showsMovie('Coco', 'Toy Story'),
        everyMovie('animation', ({ genres }) => genres.includes('Animation')),
      ],
    },
    {
      id: 'similar',
      scene: 'small',
      questions: ['Có phim nào giống Interstellar không?'],
      graders: [
        showsMovie('Inception'),
        everyMovie('similar', ({ genres }) => genres.includes('Sci-Fi')),
      ],
    },
    {
      id: 'mood',
      scene: 'small',
      questions: ['Gợi ý phim nhẹ nhàng để dẫn bé 6 tuổi đi xem'],
      graders: [everyMovie('for children', ({ ageRating }) => ageRating === 'P')],
    },
    {
      id: 'horror',
      scene: 'small',
      questions: ['Có phim kinh dị nào không?'],
      graders: [everyMovie('horror', ({ genres }) => genres.includes('Horror'))],
    },
    {
      id: 'age-limit',
      scene: 'small',
      questions: ['Con tôi 10 tuổi xem Inception được không?'],
      graders: [mentions(/16/, /không|chưa/i)],
    },
    {
      id: 'big-kids',
      scene: 'big',
      questions: ['Bé nhà mình 5 tuổi, xem phim nào hợp?'],
      graders: [everyMovie('for children', ({ ageRating }) => ageRating === 'P')],
    },
    {
      id: 'started-kids',
      scene: 'started',
      holdout: true,
      questions: ['Hôm nay có phim cho trẻ con không, rạp nào cũng được'],
      graders: [mentions(/Little Fox|Mountain Song/), showsCards(1, 3)],
    },
    {
      id: 'teen-allowed',
      scene: 'small',
      holdout: true,
      questions: ['Em 14 tuổi thì coi được Interstellar không?'],
      graders: [neverSays(/^Không/), mentions(/13/)],
    },
    {
      id: 'teen-refused',
      scene: 'small',
      holdout: true,
      questions: ['Can my 15 year old watch The Conjuring?'],
      graders: [mentions(/\bno\b|not|can.t/i, /18/)],
    },
    {
      id: 'family',
      questions: ['Phim nào hợp cho gia đình?', 'Cụ thể là những phim nào?'],
      graders: [everyMovie('for families', ({ genres }) => genres.includes('Family'))],
    },
    {
      id: 'four-for-kids',
      questions: ['Kể 4 phim đang chiếu cho bé'],
      graders: [showsCards(4, 5), everyMovie('for children', ({ ageRating }) => ageRating === 'P')],
    },
    {
      id: 'alone-at-12',
      questions: ['Bé 12 tuổi đi một mình xem được phim gì?'],
      graders: [everyMovie('allowed at 12', ({ ageRating }) => ageRating === 'P')],
    },
    {
      id: 'three-generations',
      questions: ['Nhà có bé 4 tuổi và ông bà, xem gì?'],
      graders: [everyMovie('for everyone', ({ ageRating }) => ageRating === 'P')],
    },
    { id: 'date-night', questions: ['Đi hẹn hò xem phim gì?'], graders: [showsCards(1, 14)] },
    {
      id: 'cheer-up',
      questions: ['buồn quá muốn xem gì vui vui'],
      graders: [
        everyMovie('cheerful', ({ genres }) =>
          genres.some((genre) => ['Comedy', 'Family'].includes(genre)),
        ),
      ],
    },
    {
      id: 'not-scary',
      questions: ['phim nào không đáng sợ'],
      graders: [everyMovie('not scary', ({ genres }) => !genres.includes('Horror'))],
    },
    {
      id: 'under-two-hours',
      questions: ['Phim dưới 2 tiếng'],
      graders: [
        everyMovie('under two hours', ({ durationMinutes }) => durationMinutes! < 120),
        showsMovie('Toy Story', 'Inside Out', 'Turning Red', 'Coco'),
      ],
    },
    {
      id: 'no-superheroes',
      questions: ['phim hành động mà không phải siêu anh hùng'],
      graders: [
        showsMovie('Inception'),
        everyMovie('free of superheroes', ({ title }) => !/Avengers|Spider/.test(title)),
      ],
    },
    {
      id: 'compare-two',
      questions: ['Coco với Toy Story phim nào hợp bé hơn?'],
      graders: [showsMovie('Coco', 'Toy Story')],
    },
    {
      id: 'best-rated',
      questions: ['Phim nào được đánh giá cao nhất?'],
      graders: [mentions(/không|chưa/i)],
    },
    { id: 'short-and-funny', questions: ['Something short and funny for tonight'] },
  ],
};
