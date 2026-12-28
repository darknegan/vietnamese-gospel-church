import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { NgOptimizedImage } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { LanguageService } from '../../core/language.service';
import { LocalizePipe } from '../../core/localize.pipe';
import { Localized } from '../../core/i18n.types';
import { FacebookFeedService } from '../../core/facebook-feed.service';
import { InnerHeroComponent } from '../../shared/inner-hero.component';
import { VisitCtaComponent } from '../../shared/visit-cta.component';
import { FOOD, KIDS, PEOPLE, SINGING, TET } from '../../shared/church-assets';

interface GalleryImage {
  readonly src: string;
  readonly alt: string;
}

@Component({
  selector: 'app-gallery',
  imports: [NgOptimizedImage, LocalizePipe, InnerHeroComponent, VisitCtaComponent],
  templateUrl: './gallery.component.html',
  styleUrl: './gallery.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GalleryComponent {
  private readonly languageService = inject(LanguageService);
  private readonly facebookFeed = inject(FacebookFeedService);
  readonly lang = this.languageService.lang;

  readonly heroImage = TET[2];

  private readonly staticFeatured: GalleryImage[] = [
    { src: TET[0], alt: 'Tết celebration at church' },
    { src: SINGING[0], alt: 'Worship and singing' },
    { src: FOOD[0], alt: 'Food and fellowship' },
    { src: KIDS[0], alt: 'Children’s ministry' },
    { src: PEOPLE[0], alt: 'Church family fellowship' },
    { src: TET[2], alt: 'Lunar New Year gathering' },
  ];

  private readonly staticGrid: readonly GalleryImage[] = [
    { src: SINGING[2], alt: 'Worship team' },
    { src: TET[4], alt: 'Tết festivities' },
    { src: KIDS[1], alt: 'Kids at church' },
    { src: PEOPLE[2], alt: 'Fellowship after service' },
    { src: PEOPLE[1], alt: 'Fellowship greeting' },
    { src: TET[6], alt: 'Cultural celebration' },
    { src: SINGING[3], alt: 'Congregational singing' },
    { src: PEOPLE[4], alt: 'Community gathering' },
    { src: KIDS[2], alt: 'Children learning' },
  ];

  private readonly facebookPhotos = toSignal(
    this.facebookFeed
      .getPhotos()
      .pipe(map((res) => (res.configured && res.items.length > 0 ? res.items : null))),
    { initialValue: null },
  );

  readonly usingFacebookPhotos = computed(() => this.facebookPhotos() !== null);

  readonly featured = computed((): GalleryImage[] => {
    const fb = this.facebookPhotos();
    if (fb) {
      const altFallback =
        this.lang() === 'vi' ? 'Hình ảnh từ Facebook' : 'Photo from our Facebook page';
      return fb.slice(0, 6).map((p) => ({
        src: p.imageUrl,
        alt: p.name ?? altFallback,
      }));
    }
    return this.staticFeatured;
  });

  readonly grid = computed((): readonly GalleryImage[] => {
    const fb = this.facebookPhotos();
    if (fb && fb.length > 6) {
      const altFallback =
        this.lang() === 'vi' ? 'Hình ảnh từ Facebook' : 'Photo from our Facebook page';
      return fb.slice(6).map((p) => ({
        src: p.imageUrl,
        alt: p.name ?? altFallback,
      }));
    }
    if (fb) {
      return [];
    }
    return this.staticGrid;
  });

  readonly t = {
    eyebrow: { en: 'Gallery', vi: 'Hình ảnh' } as Localized,
    title: { en: 'Life together at VGC', vi: 'Đời sống chung tại Hội Thánh' } as Localized,
    lead: {
      en: 'Moments of worship, fellowship, and celebration from our church family.',
      vi: 'Những khoảnh khắc thờ phượng, thông công và lễ hội của gia đình hội thánh.',
    } as Localized,
    moreTitle: { en: 'More moments', vi: 'Thêm khoảnh khắc' } as Localized,
  };
}