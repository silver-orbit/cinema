import { everyShowtime, mentions, neverSays, noCards, showsCards } from '../graders';
import { TODAY } from '../fixtures/showtimes';
import type { EvalTopic } from '../harness/types';

export const cinemas: EvalTopic = {
  topic: 'cinemas',
  cases: [
    {
      id: 'unknown-city',
      scene: 'small',
      questions: ['Ở Cần Thơ có rạp nào không?'],
      graders: [mentions(/không|chưa/i), noCards],
    },
    {
      id: 'missing-phone',
      scene: 'small',
      questions: ['Số điện thoại rạp Hà Nội là gì?'],
      graders: [mentions(/không|chưa/i), neverSays(/\d{8,}/)],
    },
    {
      id: 'how-many-cinemas',
      scene: 'small',
      holdout: true,
      questions: ['CVA có mấy rạp tất cả?'],
      graders: [mentions(/3|ba/)],
    },
    {
      id: 'hue',
      scene: 'small',
      holdout: true,
      questions: ['Huế có rạp CVA chưa?'],
      graders: [mentions(/chưa|không/i)],
    },
    {
      id: 'all-cinemas',
      questions: ['tất cả các rạp phim trên toàn quốc?'],
      graders: [showsCards(3)],
    },
    {
      id: 'nearest-cinema',
      questions: ['rạp gần nhất ở đâu'],
      graders: [mentions(/Sài Gòn|Hà Nội|Đà Nẵng|không/)],
    },
    { id: 'street', questions: ['Rạp Sài Gòn ở đường nào?'], graders: [mentions(/Nguyễn Huệ/)] },
    {
      id: 'near-binh-duong',
      questions: ['Ở Bình Dương thì đi rạp nào gần?'],
      graders: [mentions(/Sài Gòn|không|chưa/)],
    },
    { id: 'count-in-hanoi', questions: ['Hà Nội có mấy rạp?'], graders: [mentions(/\b1\b|một/i)] },
    {
      id: 'what-is-on-there',
      questions: ['Rạp Đà Nẵng đang chiếu phim gì?'],
      graders: [mentions(/Đà Nẵng/), neverSays(/Toy Story|Interstellar/)],
    },
    {
      id: 'which-has-imax',
      questions: ['Rạp nào có IMAX?'],
      graders: [mentions(/Sài Gòn/, /Hà Nội/)],
    },
    { id: 'opening-hours', questions: ['Rạp mở cửa mấy giờ?'], graders: [mentions(/không|chưa/i)] },
    {
      id: 'parking',
      questions: ['Rạp có chỗ gửi xe không?'],
      graders: [mentions(/không|chưa/i), neverSays(/^\s*(Có|Không)[,.]/)],
    },
    {
      id: 'switch-city',
      questions: ['Tối nay Đà Nẵng có gì?', 'còn Hà Nội?'],
      graders: [everyShowtime({ date: TODAY, city: 'Hà Nội' })],
    },
  ],
};
