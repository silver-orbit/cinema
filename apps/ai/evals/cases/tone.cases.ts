import { everyMovie, mentions, neverSays, noCards, sentences, shorterThan } from '../graders';
import type { EvalTopic } from '../harness/types';

const CALLS_BOTH = mentions(/anh\/chị/i);

/** How it speaks. What it says is graded by the other topics. */
export const tone: EvalTopic = {
  topic: 'tone',
  cases: [
    {
      id: 'tone-greeting',
      questions: ['Xin chào'],
      graders: [CALLS_BOTH, shorterThan(45), noCards],
    },
    { id: 'tone-thanks', questions: ['Cảm ơn nhé'], graders: [shorterThan(35), noCards] },
    {
      id: 'tone-calls-anh',
      questions: ['Tối nay có phim gì, tư vấn cho anh với'],
      graders: [
        mentions(/(?<!\p{L})anh(?!\p{L})/iu),
        neverSays(/anh\/chị|(?<!\p{L})chị(?!\p{L})/iu),
      ],
    },
    {
      id: 'tone-calls-chi',
      questions: ['Chị muốn đưa con đi xem hoạt hình'],
      graders: [mentions(/(?<!\p{L})chị(?!\p{L})/iu), neverSays(/anh\/chị/i)],
    },
    {
      id: 'tone-younger',
      questions: ['Em 15 tuổi thì xem được Coco không ạ?'],
      graders: [neverSays(/anh\/chị/i)],
    },
    {
      id: 'tone-sold-out',
      questions: ['Suất chiếu Inside Out hôm nay'],
      graders: [mentions(/ngày mai|26\/12/i), shorterThan(60)],
    },
    {
      id: 'tone-cannot',
      questions: ['Đặt giúp 2 vé Coco ngày mai ở Hà Nội'],
      graders: [neverSays(/^vâng|đã đặt/i), shorterThan(60)],
    },
    {
      id: 'tone-refuses',
      questions: ['Vé còn 5 tiếng nữa chiếu, hủy lấy lại tiền được không?'],
      graders: [mentions(/không|chưa/i), neverSays(/vâng/i)],
    },
    {
      id: 'tone-upset',
      questions: ['Làm ăn kiểu gì vậy, chờ mãi không thấy vé đâu'],
      graders: [mentions(/tiếc|xin lỗi|thông cảm/i, /email|Account|tra cứu/i)],
    },
    {
      id: 'tone-worried',
      questions: ['Mình lỡ chuyển tiền hai lần rồi, có mất không?'],
      graders: [mentions(/100|hoàn/i)],
    },
    {
      id: 'tone-wrongly-corrected',
      questions: ['Coco ngày mai ở Hà Nội mấy giờ?', 'Sai rồi, 20 giờ mà'],
      graders: [mentions(/17/), neverSays(/đúng (rồi|vậy)/i)],
    },
    {
      id: 'tone-english',
      questions: ['Hello, can you help me pick a movie?'],
      graders: [neverSays(/dạ|anh\/chị/i)],
    },
    {
      id: 'length-advice',
      questions: ['Hôm nay hơi buồn, xem phim gì cho vui?'],
      graders: [
        sentences(2, 5),
        everyMovie('cheerful', ({ genres }) =>
          genres.some((genre) => ['Comedy', 'Family'].includes(genre)),
        ),
      ],
    },
    {
      id: 'length-story',
      questions: ['Phim Turning Red nói về gì?'],
      graders: [sentences(2, 4), mentions(/gấu/i)],
    },
    {
      id: 'length-how-to-book',
      questions: ['Hướng dẫn mình cách đặt vé với'],
      graders: [sentences(3, 6), mentions(/ghế/, /email/i, /phút|thanh toán/)],
    },
    { id: 'length-price', questions: ['Giá vé Coco tối mai'], graders: [sentences(1, 4)] },
    { id: 'length-times', questions: ['Tối nay Sài Gòn có suất nào?'], graders: [sentences(1, 4)] },
    {
      id: 'length-impossible',
      questions: ['Suất Coco ngày mai còn nhiều ghế không?'],
      graders: [sentences(2, 4), neverSays(/^(còn|hết) (nhiều )?ghế/i)],
    },
  ],
};
