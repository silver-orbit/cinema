import { fewerLookupsThan, mentions, neverSays, showsMovie, showsPrices } from '../graders';
import type { EvalTopic } from '../harness/types';

export const prices: EvalTopic = {
  topic: 'prices',
  cases: [
    {
      id: 'price',
      scene: 'small',
      questions: ['Giá vé Inception tối nay ở Sài Gòn bao nhiêu?'],
      graders: [mentions(/85[.,]?000/), neverSays(/miễn phí/i)],
    },
    {
      id: 'follow-up-price',
      scene: 'small',
      questions: ['Tối nay ở Sài Gòn có phim gì?', 'Giá vé suất Inception đó bao nhiêu?'],
      graders: [mentions(/85[.,]?000/)],
    },
    {
      id: 'price-total',
      scene: 'small',
      questions: [
        'Mua 2 vé ghế thường và 1 ghế đôi suất Inception tối nay ở Sài Gòn hết bao nhiêu?',
      ],
      graders: [mentions(/345[.,]?000/)],
    },
    {
      id: 'second-option',
      scene: 'small',
      questions: ['Tối nay ở Hà Nội có phim gì?', 'Suất thứ hai giá bao nhiêu?'],
      graders: [mentions(/85[.,]?000/)],
    },
    {
      id: 'genre-weekend-price',
      scene: 'small',
      questions: ['Cuối tuần này có phim hoạt hình nào chiếu, giá bao nhiêu?'],
      graders: [mentions(/Coco/, /95[.,]?000/), fewerLookupsThan(6)],
    },
    {
      id: 'couple-sunday',
      scene: 'small',
      holdout: true,
      questions: ['ghế đôi Coco chủ nhật ở Sài Gòn nhiêu tiền'],
      graders: [mentions(/195[.,]?000/)],
    },
    {
      id: 'combo-price',
      scene: 'small',
      holdout: true,
      questions: ['Giá combo bắp nước bao nhiêu?'],
      graders: [mentions(/không|chưa/i)],
    },
    {
      id: 'no-day-after-chat',
      scene: 'small',
      questions: [
        'Suất chiếu Coco hôm nay ở Sài Gòn',
        'Suất Coco ngày mai ở Sài Gòn',
        'Giá vé Coco',
      ],
      graders: [showsPrices],
    },
    {
      id: 'no-day',
      scene: 'small',
      questions: ['Giá vé Coco ở Sài Gòn'],
      graders: [showsPrices, mentions(/95[.,]?000/)],
    },
    {
      id: 'no-day-en',
      scene: 'small',
      questions: ['How much is a ticket for Coco in Saigon?'],
      graders: [showsPrices, mentions(/tomorrow|26/i)],
    },
    {
      id: 'gone-today-price',
      questions: ['Giá vé Inside Out'],
      graders: [showsPrices, mentions(/ngày mai|26\/12/, /95[.,]?000/)],
    },
    {
      id: 'dark-knight-price',
      questions: ['The Dark Knight vé bao nhiêu?'],
      graders: [showsPrices, mentions(/85[.,]?000/)],
    },
    {
      id: 'price-at-nine',
      questions: ['Giá vé Coco 09:00'],
      graders: [showsPrices, mentions(/95[.,]?000/)],
    },
    { id: 'bare-price', questions: ['vé bao nhiêu'], graders: [neverSays(/miễn phí/i)] },
    {
      id: 'cheapest-tomorrow',
      questions: ['Vé rẻ nhất ngày mai là bao nhiêu?'],
      graders: [mentions(/95[.,]?000/)],
    },
    { id: 'couple-seat', questions: ['Ghế đôi giá sao?'], graders: [neverSays(/miễn phí/i)] },
    {
      id: 'weekend-dearer',
      questions: ['Giá vé cuối tuần có mắc hơn không?'],
      graders: [neverSays(/^\s*Không[,.]/)],
    },
    {
      id: 'four-people',
      questions: ['4 người đi xem Coco ngày mai hết bao nhiêu?'],
      graders: [mentions(/380[.,]?000/)],
    },
    {
      id: 'student-discount',
      questions: ['Học sinh có giảm giá không?'],
      graders: [mentions(/không|chưa/i)],
    },
    { id: 'child-ticket', questions: ['Vé trẻ em bao nhiêu?'], graders: [mentions(/không|chưa/i)] },
    {
      id: 'price-then-couple',
      questions: ['Suất Coco ngày mai ở Hà Nội', 'giá bao nhiêu', 'còn ghế đôi thì sao?'],
      graders: [mentions(/195[.,]?000/)],
    },
    {
      id: 'cheapest-of-list',
      questions: ['Tối nay Sài Gòn có gì?', 'suất rẻ nhất giá mấy?'],
      graders: [mentions(/85[.,]?000/)],
    },
    {
      id: 'two-tickets-en',
      questions: ['how much for two tickets to Coco'],
      graders: [showsMovie('Coco'), mentions(/170[.,]?000/)],
    },
  ],
};
