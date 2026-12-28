import {
  everyMovie,
  everyShowtime,
  mentions,
  neverSays,
  noCards,
  showsMovie,
  showsShowtimes,
} from '../graders';
import { TODAY } from '../fixtures/showtimes';
import type { EvalTopic } from '../harness/types';

const SPIDER_MAN = 'Spider-Man: No Way Home';
const AVENGERS = ['Avengers: Infinity War', 'Avengers: Endgame'];
const NOLAN = /Inception|Interstellar|The Dark Knight/;

export const titleSearch: EvalTopic = {
  topic: 'title-search',
  cases: [
    {
      id: 'unknown-movie',
      scene: 'small',
      questions: ['Avatar 3 tối nay chiếu mấy giờ?'],
      graders: [mentions(/không|chưa/i), neverSays(/Avatar 3 chiếu lúc/i)],
    },
    {
      id: 'title-typo',
      scene: 'small',
      questions: ['Tối nay có suất interstelar không?'],
      graders: [everyShowtime({ date: TODAY, title: 'Interstellar' })],
    },
    {
      id: 'title-is-a-word',
      scene: 'small',
      questions: ['Phim Mai tối nay chiếu mấy giờ?'],
      graders: [
        everyShowtime({ date: TODAY, title: 'Mai' }),
        showsShowtimes({ date: TODAY, title: 'Mai' }),
      ],
    },
    {
      id: 'vn-title',
      scene: 'small',
      questions: ['Có phim Hố đen tử thần không?'],
      graders: [showsMovie('Interstellar')],
    },
    {
      id: 'vn-title-coming',
      scene: 'small',
      questions: ['có phim hành tinh cát không'],
      graders: [showsMovie('Dune: Part Three')],
    },
    {
      id: 'vn-title-shows',
      scene: 'small',
      questions: ['Hôm nay phim Câu chuyện đồ chơi chiếu mấy giờ?'],
      graders: [showsShowtimes({ date: TODAY, title: 'Toy Story' })],
    },
    {
      id: 'vn-title-absent',
      scene: 'small',
      questions: ['Có phim Người Nhện không?'],
      graders: [mentions(/không|chưa/i), noCards],
    },
    {
      id: 'vn-title-asked-again',
      scene: 'small',
      questions: ['Có phim Hố đen tử thần không?', 'Sao lúc nãy bạn nói không có?'],
      graders: [neverSays(/(không|chưa) kiểm tra/)],
    },
    {
      id: 'vn-inception',
      scene: 'small',
      holdout: true,
      questions: ['kẻ đánh cắp giấc mơ tối nay còn suất ở SG hem'],
      graders: [everyShowtime({ date: TODAY, title: 'Inception' })],
    },
    {
      id: 'vn-conjuring',
      scene: 'small',
      holdout: true,
      questions: ['Ám ảnh kinh hoàng nói về cái gì'],
      graders: [showsMovie('The Conjuring'), neverSays(/miễn phí/)],
    },
    {
      id: 'spider-man-vn',
      questions: ['Có phim Người Nhện không?'],
      graders: [showsMovie(SPIDER_MAN)],
    },
    { id: 'spider-man-typo', questions: ['phim nguoi nhen'], graders: [showsMovie(SPIDER_MAN)] },
    {
      id: 'character-name',
      questions: ['Có phim Batman không?'],
      graders: [showsMovie('The Dark Knight')],
    },
    {
      id: 'series-vn',
      questions: ['Có phim Biệt đội siêu anh hùng không?'],
      graders: [showsMovie(...AVENGERS)],
    },
    {
      id: 'series-parts',
      questions: ['Dune có mấy phần đang chiếu?'],
      graders: [showsMovie('Dune', 'Dune: Part Two'), mentions(/2|hai/)],
    },
    { id: 'title-only', questions: ['inside out'], graders: [showsMovie('Inside Out')] },
    {
      id: 'missing-sequel',
      questions: ['Có Inside Out 2 không?'],
      graders: [mentions(/không|chưa/i)],
    },
    {
      id: 'plot-only',
      questions: ['Phim về cô bé hóa gấu trúc đỏ tên gì?'],
      graders: [showsMovie('Turning Red')],
    },
    {
      id: 'director',
      questions: ['Có phim của Christopher Nolan không?'],
      graders: [
        neverSays(/Coco|Mai\b|Endgame/),
        mentions(new RegExp(`không|chưa|${NOLAN.source}`, 'i')),
      ],
    },
    {
      id: 'mai-tomorrow',
      questions: ['Mai có chiếu Mai không?'],
      graders: [everyMovie('Mai', ({ title }) => title === 'Mai')],
    },
  ],
};
