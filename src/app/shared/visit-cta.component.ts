import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { LanguageService } from '../core/language.service';
import { LocalizePipe } from '../core/localize.pipe';
import { Localized } from '../core/i18n.types';
import { SITE } from './site.data';

@Component({
  selector: 'app-visit-cta',
  imports: [RouterLink, ButtonModule, LocalizePipe],
  template: `
    <section class="visit-cta">
      <div class="vgc-container">
        @if (showEyebrow()) {
          <p class="visit-cta__eyebrow">{{ labels().eyebrow | localize: lang() }}</p>
        }
        <h2 class="visit-cta__title">{{ labels().title | localize: lang() }}</h2>
        @if (labels().info) {
          <p class="visit-cta__info">{{ labels().info | localize: lang() }}</p>
        }
        <div class="visit-cta__btns">
          @if (variant() === 'dual') {
            <a
              pButton
              size="large"
              [routerLink]="'/visit'"
              styleClass="visit-cta__btn-ivory"
              [label]="labels().planVisit | localize: lang()"
            ></a>
            <a
              pButton
              size="large"
              [outlined]="true"
              [href]="site.mapUrl"
              target="_blank"
              rel="noopener"
              styleClass="visit-cta__btn-outline"
              [label]="labels().directions | localize: lang()"
            ></a>
          } @else {
            <a pButton size="large" [routerLink]="'/visit'" [label]="labels().planVisit | localize: lang()"></a>
          }
        </div>
      </div>
    </section>
  `,
  styles: `
    :host {
      display: block;
    }
    :host ::ng-deep .visit-cta__btn-ivory {
      background: var(--vgc-ivory) !important;
      border-color: var(--vgc-ivory) !important;
      color: var(--vgc-crimson) !important;
    }
    :host ::ng-deep .visit-cta__btn-outline {
      border-color: var(--vgc-ivory) !important;
      color: var(--vgc-ivory) !important;
      background: transparent !important;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VisitCtaComponent {
  private readonly languageService = inject(LanguageService);
  readonly lang = this.languageService.lang;
  readonly site = SITE;

  readonly variant = input<'dual' | 'single'>('dual');
  readonly showEyebrow = input(true);

  readonly labels = input<{
    eyebrow: Localized;
    title: Localized;
    info?: Localized;
    planVisit: Localized;
    directions: Localized;
  }>({
    eyebrow: { en: 'Visit us', vi: 'Ghé thăm chúng tôi' },
    title: { en: 'We would love to meet you this Sunday.', vi: 'Chúng tôi rất mong gặp bạn Chúa Nhật này.' },
    info: {
      en: 'Rogers, AR · Sundays at 3:00 PM',
      vi: 'Rogers, AR · Chúa Nhật lúc 3:00 PM',
    },
    planVisit: { en: 'Plan a visit', vi: 'Lên kế hoạch ghé thăm' },
    directions: { en: 'Get directions', vi: 'Chỉ đường' },
  });
}