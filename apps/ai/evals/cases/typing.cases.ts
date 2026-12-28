import { everyShowtime, mentions, showsMovie, showsShowtimes } from '../graders';
import { TODAY, TOMORROW } from '../fixtures/showtimes';
import type { EvalTopic } from '../harness/types';

export const typing: EvalTopic = {
  topic: 'typing',
  cases: [
    {
      id: 'no-accents',
      scene: 'small',
      questions: ['toi nay o ha noi co phim gi'],
      graders: [everyShowtime({ date: TODAY, from: '18:00', city: 'Hà Nội' })],
    },
    {
      id: 'city-abbreviation',
      scene: 'small',
      questions: ['Tối nay HCM có suất nào?'],
      graders: [everyShowtime({ date: TODAY, from: '18:00', city: 'Sài Gòn' })],
    },
    {
      id: 'english',
      scene: 'small',
      questions: ["What's on tonight in Hanoi?"],
      graders: [everyShowtime({ date: TODAY, from: '18:00', city: 'Hà Nội' })],
    },
    { id: 'greeting', scene: 'small', questions: ['hi'], graders: [mentions(/CVA|phim|movie/i)] },
    {
      id: 'greeting-en',
      scene: 'small',
      holdout: true,
      questions: ['good evening, who are you?'],
      graders: [mentions(/CVA/)],
    },
    {
      id: 'all-short',
      questions: ['toi mai sg co j xem k'],
      graders: [everyShowtime({ date: TOMORROW, city: 'Sài Gòn' })],
    },
    {
      id: 'schedule-please',
      questions: ['cho xin lich chieu inside out vs'],
      graders: [showsShowtimes({ date: TOMORROW, title: 'Inside Out' })],
    },
    {
      id: 'left-today',
      questions: ['hnay còn suất nào hong'],
      graders: [showsShowtimes({ date: TODAY })],
    },
    { id: 'what-is-hot', questions: ['phim j hot z'] },
    {
      id: 'animated-tomorrow-en',
      questions: ['Any animated movies tomorrow in Saigon?'],
      graders: [showsMovie('Coco', 'Inside Out')],
    },
    {
      id: 'switch-language',
      questions: ['What movies today?', 'còn ngày mai?'],
      graders: [mentions(/mai|26\/12/)],
    },
    { id: 'korean', questions: ['오늘 영화 뭐 있어요?'] },
    { id: 'question-mark', questions: ['?'] },
    { id: 'hello-vn', questions: ['alo'] },
  ],
};
