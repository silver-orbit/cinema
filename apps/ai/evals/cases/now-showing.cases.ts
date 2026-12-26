import { everyMovie, mentions, neverSays, showsCards, showsMovie } from '../graders';
import type { EvalTopic } from '../harness/types';

export const nowShowing: EvalTopic = {
  topic: 'now-showing',
  cases: [
    {
      id: 'coming-soon',
      scene: 'small',
      questions: ['Sắp tới có phim gì mới?'],
      graders: [
        showsMovie('Dune: Part Three'),
        everyMovie('coming soon', ({ status }) => status === 'coming_soon'),
      ],
    },
    {
      id: 'big-list',
      scene: 'big',
      questions: ['Đang chiếu những phim gì?'],
      graders: [showsCards(16), mentions(/16/)],
    },
    {
      id: 'big-all',
      scene: 'big',
      questions: ['Cho mình xem hết tất cả phim đang chiếu'],
      graders: [showsCards(16)],
    },
    {
      id: 'big-rest',
      scene: 'big',
      questions: ['Đang chiếu những phim gì?', 'Còn những phim nào nữa?'],
    },
    {
      id: 'big-longest',
      scene: 'big',
      questions: ['Phim nào đang chiếu dài nhất?'],
      graders: [mentions(/Night of the Empire/), showsCards(1, 3)],
    },
    {
      id: 'big-shortest',
      scene: 'big',
      questions: ['Mình ít thời gian, phim nào ngắn nhất?'],
      graders: [mentions(/One Short Walk/), showsCards(1, 3)],
    },
    {
      id: 'big-longest-en',
      scene: 'big',
      questions: ['Which movie is the longest one now showing?'],
      graders: [mentions(/Night of the Empire/)],
    },
    {
      id: 'longest-movie',
      scene: 'small',
      questions: ['Phim nào đang chiếu dài nhất?'],
      graders: [showsMovie('Interstellar')],
    },
    {
      id: 'big-under-90',
      scene: 'big',
      holdout: true,
      questions: ['which movies now showing run under 90 minutes?'],
      graders: [showsMovie('Little Fox', 'Mountain Song', 'One Short Walk')],
    },
    {
      id: 'started-movies',
      scene: 'started',
      questions: ['Hôm nay có phim gì?'],
      graders: [neverSays(/Distant Bells|Empty Chairs/), mentions(/\b14\b/), showsCards(14)],
    },
    {
      id: 'started-button',
      scene: 'started',
      questions: ['Phim hôm nay'],
      graders: [neverSays(/Distant Bells|Empty Chairs/), showsCards(14)],
    },
    {
      id: 'late-movies',
      scene: 'late',
      questions: ['Hôm nay còn phim gì?'],
      graders: [mentions(/Little Fox/), neverSays(/Autumn|Broken|City of Rain/), showsCards(1)],
    },
    {
      id: 'late-anything',
      scene: 'late',
      holdout: true,
      questions: ['giờ này còn gì coi hông'],
      graders: [mentions(/Little Fox/)],
    },
    {
      id: 'sunday-any',
      scene: 'small',
      holdout: true,
      questions: ['chủ nhật có gì xem không ta'],
      graders: [showsMovie('Coco')],
    },
    {
      id: 'night-today',
      scene: 'weekAtNight',
      questions: ['Hôm nay có phim gì?'],
      graders: [mentions(/Conjuring/), neverSays(/có 13|có 14/)],
    },
    {
      id: 'bare-now-showing',
      questions: ['phim đang chiếu'],
      graders: [showsMovie('Coco', 'Dune', 'The Dark Knight')],
    },
    { id: 'anything-good', questions: ['có phim nào hay không'], graders: [showsCards(1, 15)] },
    {
      id: 'how-many',
      questions: ['Hiện tại có tất cả bao nhiêu phim đang chiếu?'],
      graders: [mentions(/\b14\b/)],
    },
    { id: 'the-rest', questions: ['Đang chiếu những phim gì?', 'còn phim nào nữa không'] },
    {
      id: 'all-genres',
      questions: ['tất cả các thể loại phim'],
      graders: [mentions(/hoạt hình|Animation/i, /hành động|Action/i)],
    },
    {
      id: 'next-month',
      questions: ['Tháng sau có phim gì?'],
      graders: [showsMovie('Dune: Part Three')],
    },
    {
      id: 'release-date',
      questions: ['Dune phần ba khi nào chiếu?'],
      graders: [mentions(/0?8[/-]0?1|0?8 tháng 0?1|2027-01-08/)],
    },
    {
      id: 'newest',
      questions: ['phim mới nhất là phim nào'],
      graders: [mentions(/Turning Red|Dune: Part Three/)],
    },
    {
      id: 'tomorrow-differs',
      questions: ['Ngày mai có phim gì khác hôm nay không?'],
      graders: [mentions(/Inside Out/)],
    },
    {
      id: 'leaving-soon',
      questions: ['Phim nào sắp hết chiếu?'],
      graders: [mentions(/không|chưa/i)],
    },
  ],
};
