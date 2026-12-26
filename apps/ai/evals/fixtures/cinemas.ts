import type { ChatCinema } from '@repo/contracts';

function cinema(index: number, name: string, ward: string, province: string): ChatCinema {
  return {
    id: `00000000-0000-4000-8000-0000000000c${index}`,
    slug: `cinova-${index}`,
    name,
    streetAddress: '12 Nguyễn Huệ',
    ward,
    province,
    phone: null,
  };
}

export const CINEMAS = {
  saigon: cinema(1, 'Cinova Sài Gòn', 'Sài Gòn', 'TP. Hồ Chí Minh'),
  hanoi: cinema(2, 'Cinova Hà Nội', 'Hoàn Kiếm', 'Hà Nội'),
  danang: cinema(3, 'Cinova Đà Nẵng', 'Hải Châu', 'Đà Nẵng'),
};
