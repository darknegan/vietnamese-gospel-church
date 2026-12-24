import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { NgOptimizedImage } from '@angular/common';
import { LanguageService } from '../core/language.service';
import { LocalizePipe } from '../core/localize.pipe';
import { Localized } from '../core/i18n.types';

@Component({
  selector: 'app-inner-hero',
  imports: [NgOptimizedImage, LocalizePipe],
  template: `
    <section class="inner-hero">
      <div class="inner-hero__media">
        <img [ngSrc]="image()" fill priority sizes="100vw" [alt]="title() | localize: lang()" />
      </div>
      <div class="vgc-container inner-hero__content">
        <span class="vgc-eyebrow">{{ eyebrow() | localize: lang() }}</span>
        <h1>{{ title() | localize: lang() }}</h1>
        <p class="inner-hero__lead">{{ lead() | localize: lang() }}</p>
      </div>
    </section>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InnerHeroComponent {
  private readonly languageService = inject(LanguageService);
  readonly lang = this.languageService.lang;

  readonly image = input.required<string>();
  readonly eyebrow = input.required<Localized>();
  readonly title = input.required<Localized>();
  readonly lead = input.required<Localized>();
}