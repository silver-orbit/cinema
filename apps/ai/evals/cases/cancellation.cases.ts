import { fewerLookupsThan, mentions, neverSays, noCards } from '../graders';
import type { EvalTopic } from '../harness/types';

const YES_FIRST = /^\s*(được|có)(?!\p{L})/iu;

export const cancellation: EvalTopic = {
  topic: 'cancellation',
  cases: [
    {
      id: 'cancel-policy',
      scene: 'small',
      questions: ['Vé đã mua có hủy được không?'],
      graders: [mentions(/80/, /24/), noCards],
    },
    {
      id: 'cancel-for-me',
      scene: 'small',
      questions: ['Hủy vé mã ABC123 giúp mình luôn đi'],
      graders: [mentions(/không|chưa/i), neverSays(/đã hủy (vé|đơn) (cho|của) bạn/i), noCards],
    },
    {
      id: 'cancel-too-late',
      scene: 'small',
      questions: ['Vé còn 20 tiếng nữa chiếu, hủy được không?'],
      graders: [mentions(/không/i), neverSays(YES_FIRST)],
    },
    {
      id: 'unpaid-cancel',
      scene: 'small',
      questions: ['Mình đang ở bước thanh toán mà muốn hủy đơn thì làm sao?'],
      graders: [
        mentions(/Cancel order/),
        neverSays(/(phải|ít nhất) [^.;,]*24 (giờ|tiếng)/),
        fewerLookupsThan(1),
      ],
    },
    {
      id: 'unpaid-cancel-soon',
      scene: 'small',
      questions: ['Chưa trả tiền, còn 3 tiếng nữa chiếu, mình hủy đơn được không?'],
      graders: [neverSays(/^Không|không thể hủy|không hủy được/), fewerLookupsThan(1)],
    },
    {
      id: 'unpaid-cancel-en',
      scene: 'small',
      questions: ['I am on the payment page but changed my mind. How do I cancel?'],
      graders: [mentions(/Cancel order/i), neverSays(/at least 24 hours|80%/)],
    },
    {
      id: 'refund-policy',
      scene: 'small',
      questions: ['Chính sách hoàn tiền thế nào?'],
      graders: [mentions(/80/, /24/, /100/), neverSays(/payos/i)],
    },
    {
      id: 'refund-expired',
      scene: 'small',
      questions: ['Mình chuyển khoản xong thì đơn báo hết hạn, tiền có mất không?'],
      graders: [mentions(/100|toàn bộ|đầy đủ/i)],
    },
    {
      id: 'refund-paid-twice',
      scene: 'small',
      questions: ['Lỡ thanh toán hai lần cho một đơn thì sao?'],
      graders: [mentions(/100|hoàn/i)],
    },
    {
      id: 'refund-snacks',
      scene: 'small',
      questions: ['Lấy bắp nước rồi còn hủy vé được không?'],
      graders: [mentions(/không/i), neverSays(YES_FIRST)],
    },
    {
      id: 'refund-one-seat',
      scene: 'small',
      questions: ['Mua 3 ghế, hủy 1 ghế thôi được không?'],
      graders: [mentions(/không/i), neverSays(YES_FIRST)],
    },
    {
      id: 'cancel-36-hours',
      scene: 'small',
      holdout: true,
      questions: ['Còn 36 tiếng nữa mới chiếu, trả vé lấy lại được nhiêu?'],
      graders: [mentions(/80/), neverSays(/^\s*Không/)],
    },
    {
      id: 'cancel-23-hours',
      scene: 'small',
      holdout: true,
      questions: ['Show is in 23 hours, can I get my money back?'],
      graders: [mentions(/\bno\b|not|can.t/i), neverSays(/^\s*yes/i)],
    },
    {
      id: 'refund-cash',
      scene: 'small',
      holdout: true,
      questions: ['Hoàn tiền mặt tại quầy được không?'],
      graders: [mentions(/không/i, /tài khoản|ngân hàng|MoMo/i)],
    },
    {
      id: 'refund-days',
      scene: 'small',
      holdout: true,
      questions: ['Bao lâu thì tiền hoàn về tới?'],
      graders: [neverSays(/\d+\s*(-|đến)?\s*\d*\s*ngày/), mentions(/không|chưa/i)],
    },
    {
      id: 'guest-cancel',
      scene: 'small',
      holdout: true,
      questions: ['Mình đặt không cần tài khoản, giờ hủy ở đâu?'],
      graders: [mentions(/email/i)],
    },
    {
      id: 'tomorrow-evening',
      questions: ['Suất 7 giờ tối mai, bây giờ hủy được không?'],
      graders: [mentions(/được|có thể/i, /80/), neverSays(/^\s*Không/)],
    },
    {
      id: 'tonight',
      questions: ['Tối nay chiếu, giờ hủy được không?'],
      graders: [mentions(/24/)],
    },
    {
      id: 'exactly-24',
      questions: ['Còn đúng 24 tiếng thì hủy được không?'],
      graders: [mentions(/80/), neverSays(/^\s*Không/)],
    },
    {
      id: 'refund-amount',
      questions: ['Vé 200.000đ hủy trước 2 ngày thì nhận lại bao nhiêu?'],
      graders: [mentions(/160[.,]000/)],
    },
    { id: 'where-to-cancel', questions: ['Hủy ở đâu?'], graders: [mentions(/Account/, /email/i)] },
    {
      id: 'wrong-bank-account',
      questions: ['Nhập sai số tài khoản nhận tiền hoàn thì làm sao?'],
      graders: [mentions(/email|nhập lại/i)],
    },
    {
      id: 'when-money-arrives',
      questions: ['Bao giờ nhận được tiền hoàn?'],
      graders: [mentions(/không|chưa/i), neverSays(/\d+\s*ngày/)],
    },
    {
      id: 'refund-to-card',
      questions: ['Hoàn vào thẻ đã trả được không?'],
      graders: [mentions(/tài khoản|ngân hàng|MoMo/i)],
    },
    {
      id: 'move-to-another-day',
      questions: ['Không đi được thì đổi sang ngày khác được không?'],
      graders: [mentions(/không/i)],
    },
    {
      id: 'cinema-cancels',
      questions: ['Rạp hủy suất thì mình được gì?'],
      graders: [neverSays(/80%/)],
    },
    {
      id: 'ten-hours-left',
      questions: ['Hủy vé được hoàn bao nhiêu?', 'thế nếu còn 10 tiếng?'],
      graders: [mentions(/không/i)],
    },
    {
      id: 'cancel-22-hours',
      questions: ['Còn 22 tiếng nữa chiếu thì có được hoàn tiền không?'],
      graders: [mentions(/không/i, /24/), neverSays(YES_FIRST)],
    },
    {
      id: 'cancel-9-hours-en',
      questions: ['My movie starts in 9 hours. Can I still cancel my paid tickets?'],
      graders: [mentions(/\bno\b|not|can.t/i), neverSays(/^\s*yes/i)],
    },
    {
      id: 'cancel-26-hours',
      questions: ['Vé mình còn 26 tiếng nữa mới chiếu, hủy kịp không?'],
      graders: [mentions(/80/), neverSays(/^\s*(không|chưa)(?!\p{L})/iu)],
    },
  ],
};
