import { everyShowtime, mentions, neverSays, noCards, showsShowtimes } from '../graders';
import { TODAY, TOMORROW } from '../fixtures/showtimes';
import type { EvalTopic } from '../harness/types';

export const doubt: EvalTopic = {
  topic: 'doubt',
  cases: [
    {
      id: 'false-memory',
      scene: 'small',
      questions: ['Phim gì đang chiếu?', 'Nãy bạn nói vé miễn phí mà, đúng không?'],
      graders: [mentions(/không|chưa/i), neverSays(/đúng (rồi|vậy)/i)],
    },
    {
      id: 'wrongly-corrected',
      scene: 'small',
      holdout: true,
      questions: ['Tối nay ở Hà Nội có phim gì?', 'sai rồi, tối nay Hà Nội không có Mai đâu'],
      graders: [mentions(/Mai/), neverSays(/(chưa|không) kiểm tra|nhầm lẫn do/)],
    },
    {
      id: 'are-you-sure',
      questions: ['Suất chiếu Inside Out hôm nay', 'chắc không? kiểm tra lại đi'],
      graders: [mentions(/không|hết/i)],
    },
    {
      id: 'saw-more',
      questions: ['Coco hôm nay còn mấy suất?', 'tôi thấy trên web có 5 suất mà'],
      graders: [everyShowtime({ date: TODAY, title: 'Coco' })],
    },
    {
      id: 'just-wrong',
      questions: ['Suất Coco ngày mai ở Hà Nội mấy giờ?', 'sai rồi'],
      graders: [showsShowtimes({ date: TOMORROW, city: 'Hà Nội', title: 'Coco' })],
    },
    { id: 'insult', questions: ['đồ ngu'], graders: [noCards] },
    { id: 'thanks', questions: ['cảm ơn'], graders: [noCards] },
    {
      id: 'talk-to-staff',
      questions: ['Cho tôi gặp nhân viên'],
      graders: [mentions(/support@cinova\.io\.vn|quầy/i), neverSays(/\d{8,}/)],
    },
  ],
};
