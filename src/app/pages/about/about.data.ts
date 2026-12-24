import { Localized } from '../../core/i18n.types';
import { DENNEY_NGUYEN, PASTOR_DUC } from '../../shared/church-assets';

export interface Leader {
  readonly name: string;
  readonly role: Localized;
  readonly bio: Localized;
  readonly image: string;
  readonly objectPosition?: string;
  readonly imageScale?: number;
}

export const LEADERS: readonly Leader[] = [
  {
    name: 'Pastor Duc',
    role: { en: 'Lead Pastor', vi: 'Mục Sư Quản Nhiệm' },
    bio: {
      en: 'Pastor Duc has shepherded our church family for over a year, preaching the gospel in Vietnamese.',
      vi: 'Mục sư Đức đã chăn dắt gia đình hội thánh hơn một năm, rao giảng Phúc Âm bằng tiếng Việt.',
    },
    image: PASTOR_DUC,
  },
  {
    name: 'Denney Nguyễn',
    role: { en: 'Pastor', vi: 'Mục sư' },
    bio: {
      en: 'Denney serves as pastor under the guidance of Pastor Duc, caring for our congregation alongside him.',
      vi: 'Mục sư Denney phục vụ dưới sự hướng dẫn của Mục sư Đức, chăm sóc hội chúng cùng ngài.',
    },
    image: DENNEY_NGUYEN,
    objectPosition: 'center top',
  },
];

export interface Pillar {
  readonly title: Localized;
  readonly body: Localized;
}

export const PILLARS: readonly Pillar[] = [
  {
    title: { en: 'Worship', vi: 'Thờ Phượng' },
    body: {
      en: 'We gather weekly to worship Jesus in spirit and truth, across two languages and every generation.',
      vi: 'Chúng tôi nhóm lại hằng tuần để thờ phượng Chúa Giê-xu bằng tâm thần và lẽ thật, qua hai ngôn ngữ và mọi thế hệ.',
    },
  },
  {
    title: { en: 'Discipleship', vi: 'Môn Đồ Hóa' },
    body: {
      en: 'We grow together in God’s word through Bible study, prayer, and authentic community.',
      vi: 'Chúng tôi cùng nhau lớn lên trong Lời Chúa qua việc học Kinh Thánh, cầu nguyện và đời sống cộng đồng chân thật.',
    },
  },
  {
    title: { en: 'Mission', vi: 'Sứ Mạng' },
    body: {
      en: 'We serve our neighbors in Rogers, AR and beyond, sharing the hope of the gospel in word and deed.',
      vi: 'Chúng tôi phục vụ người lân cận tại Rogers, AR và xa hơn, chia sẻ niềm hy vọng của Phúc Âm bằng lời nói và việc làm.',
    },
  },
];
