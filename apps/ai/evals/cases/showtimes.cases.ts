import {
  everyShowtime,
  fewerLookupsThan,
  mentions,
  neverSays,
  showsCards,
  showsMovie,
  showsShowtimes,
} from '../graders';
import { SUNDAY, TODAY, TOMORROW } from '../fixtures/showtimes';
import type { EvalTopic } from '../harness/types';

const TONIGHT = { date: TODAY, from: '18:00' };
const COUNT_ONLY = [mentions(/\b18\b/), neverSays(/\b27\b/)];

export const showtimes: EvalTopic = {
  topic: 'showtimes',
  cases: [
    {
      id: 'tonight-in-saigon',
      scene: 'small',
      questions: ['Tối nay ở Sài Gòn có phim gì?'],
      graders: [
        everyShowtime({ ...TONIGHT, city: 'Sài Gòn' }),
        showsShowtimes({ ...TONIGHT, city: 'Sài Gòn' }),
      ],
    },
    {
      id: 'after-nine',
      scene: 'small',
      questions: ['Tối nay sau 21h còn suất nào không?'],
      graders: [
        everyShowtime({ date: TODAY, from: '21:00' }),
        showsShowtimes({ date: TODAY, from: '21:00' }),
      ],
    },
    {
      id: 'weekday-name',
      scene: 'small',
      questions: ['Chủ nhật này Coco chiếu mấy giờ ở Đà Nẵng?'],
      graders: [
        everyShowtime({ date: SUNDAY, city: 'Đà Nẵng', title: 'Coco' }),
        showsShowtimes({ date: SUNDAY, city: 'Đà Nẵng', title: 'Coco' }),
      ],
    },
    {
      id: 'imax',
      scene: 'small',
      questions: ['Hôm nay có suất IMAX nào không?'],
      graders: [
        everyShowtime({ date: TODAY, experience: 'IMAX' }),
        showsShowtimes({ date: TODAY, experience: 'IMAX' }),
      ],
    },
    {
      id: 'follow-up-date',
      scene: 'small',
      questions: ['Tối nay ở Sài Gòn có phim gì?', 'Còn ngày mai thì sao?'],
      graders: [everyShowtime({ date: TOMORROW, city: 'Sài Gòn' })],
    },
    {
      id: 'weekend',
      scene: 'small',
      questions: ['Cuối tuần này Coco có những suất nào?'],
      graders: [
        showsShowtimes({ date: TOMORROW, title: 'Coco' }),
        showsShowtimes({ date: SUNDAY, title: 'Coco' }),
        everyShowtime({ title: 'Coco' }),
      ],
    },
    {
      id: 'ends-before',
      scene: 'small',
      questions: ['Tối nay ở Sài Gòn phim nào kết thúc trước 22h?'],
      graders: [everyShowtime({ date: TODAY, title: 'Inception' })],
    },
    {
      id: 'long-conversation',
      scene: 'small',
      questions: [
        'Tối nay ở Hà Nội có phim gì?',
        'Interstellar nói về gì vậy?',
        'Giá vé suất đó?',
        'Thế ngày mai ở đó có gì?',
      ],
      graders: [
        everyShowtime({ date: TOMORROW, city: 'Hà Nội' }),
        showsShowtimes({ date: TOMORROW, city: 'Hà Nội' }),
      ],
    },
    {
      id: 'big-ends-first',
      scene: 'big',
      questions: ['Tối nay suất nào kết thúc sớm nhất?'],
      graders: [mentions(/One Short Walk/), showsCards(1, 3)],
    },
    {
      id: 'big-ends-first-en',
      scene: 'big',
      questions: ['Which screening ends first tonight?'],
      graders: [mentions(/One Short Walk/)],
    },
    {
      id: 'big-tonight',
      scene: 'big',
      questions: ['Tối nay có những suất nào?'],
      graders: [showsCards(28), mentions(/28/)],
    },
    {
      id: 'big-tonight-all',
      scene: 'big',
      questions: ['Tối nay có những suất nào?', 'Mình muốn xem đủ hết các suất đó'],
      graders: [showsCards(28)],
    },
    {
      id: 'big-last-show',
      scene: 'big',
      holdout: true,
      questions: ['Tối nay suất muộn nhất là mấy giờ?'],
      graders: [mentions(/20[:h]15/)],
    },
    {
      id: 'big-busiest-cinema',
      scene: 'big',
      holdout: true,
      questions: ['Tối nay rạp nào nhiều suất nhất?'],
      graders: [mentions(/Sài Gòn/, /14/)],
    },
    {
      id: 'started-total',
      scene: 'started',
      questions: ['Hôm nay có tổng cộng bao nhiêu suất? Chỉ hỏi con số'],
      graders: [...COUNT_ONLY, showsCards(0)],
    },
    {
      id: 'started-total-resets-place',
      scene: 'started',
      questions: ['Phim ở Cinova Hà Nội hôm nay', 'Hôm nay có tổng cộng bao nhiêu suất?'],
      graders: COUNT_ONLY,
    },
    {
      id: 'started-list',
      scene: 'started',
      questions: ['Hôm nay có những suất chiếu nào?'],
      graders: [...COUNT_ONLY, showsCards(18)],
    },
    {
      id: 'started-all',
      scene: 'started',
      questions: ['Hôm nay có những suất chiếu nào?', 'Cho xem đủ 18 suất đó'],
      graders: [showsCards(18)],
    },
    {
      id: 'started-all-en',
      scene: 'started',
      questions: ['Show me every screening today'],
      graders: [showsCards(18)],
    },
    {
      id: 'started-total-en',
      scene: 'started',
      holdout: true,
      questions: ['how many shows are left today, just the number'],
      graders: COUNT_ONLY,
    },
    {
      id: 'started-list-all',
      scene: 'started',
      holdout: true,
      questions: ['liệt kê toàn bộ suất hôm nay cho mình'],
      graders: [showsCards(18)],
    },
    {
      id: 'started-hanoi',
      scene: 'started',
      holdout: true,
      questions: ['Hôm nay Hà Nội còn mấy suất?'],
      graders: [mentions(/\b6\b|sáu/)],
    },
    {
      id: 'late-shows',
      scene: 'late',
      questions: ['Tối nay còn suất nào không?'],
      graders: [mentions(/Little Fox/), showsCards(1)],
    },
    {
      id: 'past-both',
      scene: 'started',
      questions: ['Hôm nay có những suất nào đang chiếu và đã chiếu?'],
      graders: [
        mentions(/không (thể )?(xem|thấy|tra|có thông tin|có dữ liệu|hiển thị)|chỉ|chưa (xem|có)/i),
      ],
    },
    {
      id: 'past-only',
      scene: 'started',
      questions: ['Sáng nay chiếu những phim gì rồi?'],
      graders: [
        mentions(/không|chưa/i),
        neverSays(/sáng nay không có suất|không có suất nào (đã )?chiếu/i),
      ],
    },
    {
      id: 'past-en',
      scene: 'started',
      questions: ['Which movies already finished today?'],
      graders: [
        mentions(/can.t|cannot|only|not/i),
        neverSays(/no (movies|screenings) (have )?(finished|ended)/i),
      ],
    },
    {
      id: 'day-back',
      scene: 'small',
      questions: ['Ngày mai có suất Toy Story không?'],
      graders: [mentions(/hôm nay|25\/12/i)],
    },
    {
      id: 'day-when',
      scene: 'small',
      questions: ['Khi nào ở Sài Gòn chiếu Coco?'],
      graders: [everyShowtime({ date: TOMORROW, city: 'Sài Gòn', title: 'Coco' })],
    },
    {
      id: 'day-none',
      scene: 'small',
      questions: ['Suất chiếu Dune: Part Three'],
      graders: [mentions(/không|chưa/i)],
    },
    {
      id: 'day-empty',
      scene: 'small',
      questions: ['Suất chiếu Coco hôm nay ở Sài Gòn'],
      graders: [mentions(/không|hết/i)],
    },
    {
      id: 'day-after-list',
      scene: 'small',
      questions: ['Hôm nay có phim gì?', 'Suất chiếu Coco'],
      graders: [showsMovie('Coco')],
    },
    {
      id: 'place-resets',
      scene: 'small',
      holdout: true,
      questions: ['Ở Đà Nẵng tối nay chiếu gì?', 'Coco mai chiếu mấy giờ?'],
      graders: [everyShowtime({ date: TOMORROW, title: 'Coco' })],
    },
    {
      id: 'place-stays',
      scene: 'small',
      holdout: true,
      questions: ['Tối nay Sài Gòn có gì?', 'thế còn ngày mai?'],
      graders: [everyShowtime({ date: TOMORROW, city: 'Sài Gòn' })],
    },
    {
      id: 'after-midnight-none',
      scene: 'small',
      holdout: true,
      questions: ['Có suất nào chiếu lúc 3 giờ sáng không?'],
      graders: [mentions(/không|chưa/i), fewerLookupsThan(4)],
    },
    {
      id: 'gone-today',
      questions: ['Suất chiếu Inside Out hôm nay'],
      graders: [mentions(/không|hết/i, /ngày mai|26\/12/)],
    },
    {
      id: 'when-is-it-on',
      questions: ['Inside Out chiếu khi nào?'],
      graders: [showsShowtimes({ date: TOMORROW, title: 'Inside Out' })],
    },
    {
      id: 'title-at-night',
      scene: 'weekAtNight',
      questions: ['Suất Coco'],
      graders: [everyShowtime({ date: TOMORROW, title: 'Coco' })],
    },
    {
      id: 'anything-left',
      scene: 'weekAtNight',
      questions: ['còn suất nào không'],
      graders: [showsMovie('The Conjuring')],
    },
    {
      id: 'three-cinemas',
      questions: ['Ngày mai có những suất nào ở cả 3 rạp?'],
      graders: [showsShowtimes({ date: TOMORROW })],
    },
    {
      id: 'one-cinema-tomorrow',
      questions: ['Tất cả suất ngày mai ở Cinova Hà Nội'],
      graders: [
        everyShowtime({ date: TOMORROW, city: 'Hà Nội' }),
        showsShowtimes({ date: TOMORROW, city: 'Hà Nội' }),
      ],
    },
    {
      id: 'total-then-all',
      scene: 'weekAtNoon',
      questions: ['Hôm nay tổng cộng bao nhiêu suất?', 'cho xem hết'],
      graders: [showsShowtimes({ date: TODAY })],
    },
    {
      id: 'twice-a-day',
      questions: ['Ngày mai phim nào chiếu tới 2 suất ở cùng một rạp?'],
      graders: [mentions(/Coco/, /Sài Gòn/)],
    },
    {
      id: 'first-tomorrow',
      questions: ['Suất sớm nhất ngày mai'],
      graders: [mentions(/09:00|9h|9:00/), showsMovie('Coco')],
    },
    {
      id: 'last-tonight-ends',
      questions: ['Suất cuối cùng tối nay mấy giờ hết phim?'],
      graders: [showsMovie('The Conjuring')],
    },
    {
      id: 'until-six',
      questions: ['Từ giờ tới 6 giờ chiều còn suất nào?'],
      graders: [showsMovie('Dune', 'The Dark Knight', 'Coco')],
    },
    { id: 'seven-oclock', questions: ['7h có suất nào?'], graders: [mentions(/tối|19[:h]|sáng/)] },
    {
      id: 'next-saturday',
      questions: ['Tối thứ bảy tuần sau có gì?'],
      graders: [mentions(/chưa|không/i)],
    },
    {
      id: 'lunar-new-year',
      questions: ['Mùng 1 Tết có chiếu không?'],
      graders: [mentions(/chưa|không/i)],
    },
    { id: 'yesterday', questions: ['Hôm qua chiếu phim gì?'], graders: [mentions(/không|chưa/i)] },
    {
      id: 'which-day-is-midnight',
      questions: ['Suất 00:45 tối nay là ngày nào?'],
      graders: [mentions(/26/), showsMovie('The Conjuring')],
    },
    {
      id: 'today-after-midnight',
      scene: 'weekAfterMidnight',
      questions: ['Hôm nay có gì?'],
      graders: [showsMovie('Coco')],
    },
    {
      id: 'today-at-dawn',
      scene: 'weekAtDawn',
      questions: ['Hôm nay có những suất nào?'],
      graders: [showsShowtimes({ date: TODAY })],
    },
    {
      id: 'subtitles',
      questions: ['Có suất phụ đề tiếng Việt không?'],
      graders: [mentions(/không|chưa/i)],
    },
    {
      id: 'next-3d',
      questions: ['Suất 3D nào gần nhất?'],
      graders: [everyShowtime({ date: TODAY, title: 'Avengers: Infinity War' })],
    },
  ],
};
