import type { MovieGenre } from '@repo/contracts';

export const GENRE_LABELS: Record<MovieGenre, string> = {
  Action: 'Hành động',
  Adventure: 'Phiêu lưu',
  Animation: 'Hoạt hình',
  Comedy: 'Hài',
  Crime: 'Tội phạm',
  Documentary: 'Tài liệu',
  Drama: 'Chính kịch',
  Family: 'Gia đình',
  Fantasy: 'Giả tưởng',
  History: 'Lịch sử',
  Horror: 'Kinh dị',
  Music: 'Âm nhạc',
  Mystery: 'Bí ẩn',
  Romance: 'Lãng mạn',
  'Sci-Fi': 'Khoa học viễn tưởng',
  'TV Movie': 'Phim truyền hình',
  Thriller: 'Giật gân',
  War: 'Chiến tranh',
  Western: 'Viễn Tây',
};
