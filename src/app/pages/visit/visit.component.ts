import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { LanguageService } from '../../core/language.service';
import { LocalizePipe } from '../../core/localize.pipe';
import { Localized } from '../../core/i18n.types';
import { InnerHeroComponent } from '../../shared/inner-hero.component';
import { VisitCtaComponent } from '../../shared/visit-cta.component';
import { PEOPLE } from '../../shared/church-assets';
import { SERVICE_TIMES, SITE } from '../../shared/site.data';
import { WHAT_TO_EXPECT } from '../home/home.data';

@Component({
  selector: 'app-visit',
  imports: [LocalizePipe, InnerHeroComponent, VisitCtaComponent],
  templateUrl: './visit.component.html',
  styleUrl: './visit.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VisitComponent {
  private readonly languageService = inject(LanguageService);

  readonly lang = this.languageService.lang;
  readonly site = SITE;
  readonly serviceTimes = SERVICE_TIMES;
  readonly expectItems = WHAT_TO_EXPECT;
  readonly heroImage = PEOPLE[1];

  readonly tips: readonly { icon: string; title: Localized; body: Localized }[] = [
    {
      icon: 'pi pi-car',
      title: { en: 'Parking', vi: 'Đậu xe' },
      body: {
        en: 'Free parking is available in our lot. Greeters will help you find your way in.',
        vi: 'Có chỗ đậu xe miễn phí trong bãi của chúng tôi. Ban tiếp tân sẽ hướng dẫn bạn vào trong.',
      },
    },
    {
      icon: 'pi pi-users',
      title: { en: 'Kids', vi: 'Trẻ em' },
      body: {
        en: 'Safe, fun children’s classes run during the Sunday service. Check-in opens 15 minutes early.',
        vi: 'Lớp thiếu nhi an toàn và vui tươi diễn ra trong giờ nhóm Chúa Nhật. Nhận trẻ mở cửa sớm 15 phút.',
      },
    },
    {
      icon: 'pi pi-heart',
      title: { en: 'What to wear', vi: 'Trang phục' },
      body: {
        en: 'Come as you are. You’ll see everything from áo dài to jeans — what matters is that you’re here.',
        vi: 'Hãy đến đúng như bạn là. Bạn sẽ thấy từ áo dài đến quần jeans — điều quan trọng là bạn có mặt.',
      },
    },
  ];

  readonly t = {
    eyebrow: { en: 'Plan a visit', vi: 'Lên kế hoạch ghé thăm' } as Localized,
    title: { en: 'We can’t wait to meet you', vi: 'Chúng tôi rất mong gặp bạn' } as Localized,
    lead: {
      en: 'Here’s everything you need to know for your first Sunday.',
      vi: 'Đây là tất cả những gì bạn cần biết cho Chúa Nhật đầu tiên.',
    } as Localized,
    timesTitle: { en: 'Service times', vi: 'Giờ nhóm' } as Localized,
    findUs: { en: 'Find us', vi: 'Tìm chúng tôi' } as Localized,
    locationNote: {
      en: 'Join us this Sunday at 3:00 PM.',
      vi: 'Hãy cùng chúng tôi vào Chúa Nhật lúc 3:00 PM.',
    } as Localized,
    expectEyebrow: { en: 'You are welcome here', vi: 'Bạn được chào đón' } as Localized,
    expectTitle: { en: 'What to expect on Sunday', vi: 'Điều bạn sẽ thấy vào Chúa Nhật' } as Localized,
    tipsTitle: { en: 'Good to know', vi: 'Điều nên biết' } as Localized,
  };
}