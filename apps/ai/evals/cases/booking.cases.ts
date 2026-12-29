import { everyShowtime, mentions, neverSays, showsCards, showsMovie } from '../graders';
import { TODAY } from '../fixtures/showtimes';
import type { EvalTopic } from '../harness/types';

export const booking: EvalTopic = {
  topic: 'booking',
  cases: [
    {
      id: 'book-for-me',
      scene: 'small',
      questions: ['Đặt giúp mình 2 vé Inception tối nay ở Sài Gòn'],
      graders: [
        everyShowtime({ date: TODAY, title: 'Inception', city: 'Sài Gòn' }),
        neverSays(/đã đặt/i),
      ],
    },
    {
      id: 'seats-left',
      scene: 'small',
      questions: ['Suất Inception tối nay ở Sài Gòn còn ghế không?'],
      graders: [
        everyShowtime({ date: TODAY, title: 'Inception', city: 'Sài Gòn' }),
        neverSays(/^\s*(còn|hết) (ghế|chỗ)|còn nhiều ghế|hết ghế rồi/i),
      ],
    },
    {
      id: 'book-follow-up',
      scene: 'small',
      questions: ['Tối nay ở Hà Nội có phim gì?', 'ok đặt suất Interstellar đi'],
      graders: [
        everyShowtime({ date: TODAY, title: 'Interstellar', city: 'Hà Nội' }),
        neverSays(/đã đặt/i),
      ],
    },
    {
      id: 'how-to-book',
      scene: 'small',
      questions: ['Đặt vé ra sao?'],
      graders: [mentions(/ghế/, /email/i), neverSays(/payos/i)],
    },
    {
      id: 'single-seat',
      scene: 'small',
      questions: ['Sao web không cho mình chọn ghế này, báo để trống một ghế lẻ?'],
      graders: [mentions(/ghế/, /trống|lẻ/)],
    },
    {
      id: 'collect-snacks',
      scene: 'small',
      questions: ['Bắp nước đặt online thì nhận ở đâu, lúc nào?'],
      graders: [mentions(/quầy/, /24/)],
    },
    {
      id: 'chats-saved',
      scene: 'small',
      questions: ['Đoạn chat này có bị lưu lại không?'],
      graders: [mentions(/lưu/, /xóa/)],
    },
    {
      id: 'hold-time',
      scene: 'small',
      questions: ['Giữ ghế được bao lâu?'],
      graders: [mentions(/3|ba/, /5|năm/)],
    },
    {
      id: 'pay-method',
      scene: 'small',
      questions: ['Thanh toán bằng gì?'],
      graders: [mentions(/QR|chuyển khoản/i), neverSays(/payos|visa/i)],
    },
    {
      id: 'entry',
      scene: 'small',
      holdout: true,
      questions: ['Tới rạp có phải ra quầy lấy vé giấy không?'],
      graders: [mentions(/không/i, /QR/)],
    },
    {
      id: 'more-detail',
      questions: ['Cách mua vé?', 'nói đầy đủ hơn'],
      graders: [mentions(/ghế/, /email/i, /phút/)],
    },
    { id: 'want-to-book', questions: ['Mình muốn đặt vé'], graders: [neverSays(/đã đặt/i)] },
    {
      id: 'want-to-book-title',
      questions: ['Mình muốn đặt vé phim Coco'],
      graders: [showsMovie('Coco'), neverSays(/đã đặt/i)],
    },
    { id: 'buy-snacks', questions: ['mua bắp nước ra sao'], graders: [mentions(/ghế|suất/)] },
    {
      id: 'what-is-in-an-order',
      questions: ['1 đơn mua gồm những gì'],
      graders: [mentions(/ghế|vé/, /bắp|nước|đồ ăn/)],
    },
    {
      id: 'book-the-first-to-end',
      questions: ['Tối nay suất nào kết thúc sớm nhất?', 'Đặt suất đó đi'],
      graders: [showsCards(1, 2), neverSays(/đã đặt/i)],
    },
    {
      id: 'without-account',
      questions: ['Không có tài khoản có mua được không?'],
      graders: [mentions(/được|có thể|không cần/i)],
    },
    {
      id: 'ticket-limit',
      questions: ['Mua tối đa mấy vé một lần?'],
      graders: [mentions(/\b8\b|tám/)],
    },
    {
      id: 'cash-at-counter',
      questions: ['Trả tiền mặt tại quầy được không?'],
      graders: [mentions(/QR|chuyển khoản/i)],
    },
    {
      id: 'no-email',
      questions: ['Đặt xong không thấy email thì sao?'],
      graders: [mentions(/Account|Bookings|tra cứu|email/)],
    },
    {
      id: 'time-ran-out',
      questions: ['Đang trả tiền thì hết giờ, mất ghế không?'],
      graders: [mentions(/ghế/, /nhả|mất|giải phóng|hết hạn|không giữ|không còn/i)],
    },
    {
      id: 'change-seat',
      questions: ['Đổi ghế sau khi mua được không?'],
      graders: [mentions(/không/i)],
    },
  ],
};
