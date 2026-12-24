import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  inject,
  signal,
} from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map, startWith } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { LanguageService } from '../core/language.service';
import { LocalizePipe } from '../core/localize.pipe';
import { Lang, Localized } from '../core/i18n.types';
import { LOGO_LIGHT } from '../shared/church-assets';
import { NAV_ITEMS } from '../shared/nav.data';
import { SITE } from '../shared/site.data';

@Component({
  selector: 'app-site-header',
  imports: [RouterLink, RouterLinkActive, ButtonModule, LocalizePipe],
  templateUrl: './site-header.component.html',
  styleUrl: './site-header.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SiteHeaderComponent {
  private readonly languageService = inject(LanguageService);
  private readonly router = inject(Router);

  readonly lang = this.languageService.lang;
  readonly navItems = NAV_ITEMS;
  readonly site = SITE;
  readonly logoLight = LOGO_LIGHT;
  readonly mobileOpen = signal(false);
  readonly scrolled = signal(false);

  private readonly onHome = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects === '/' || e.urlAfterRedirects.startsWith('/?')),
      startWith(this.router.url === '/' || this.router.url.startsWith('/?')),
    ),
    { initialValue: this.router.url === '/' || this.router.url.startsWith('/?') },
  );

  readonly isHome = () => this.onHome() ?? false;

  readonly giveLabel: Localized = { en: 'Give', vi: 'Dâng Hiến' };
  readonly visitLabel: Localized = { en: 'Plan a Visit', vi: 'Ghé Thăm' };
  readonly menuLabel: Localized = { en: 'Menu', vi: 'Trình Đơn' };

  @HostListener('window:scroll')
  onScroll(): void {
    this.scrolled.set(window.scrollY > 24);
  }

  setLang(lang: Lang): void {
    this.languageService.set(lang);
  }

  toggleMobile(): void {
    this.mobileOpen.update((open) => !open);
  }

  closeMobile(): void {
    this.mobileOpen.set(false);
  }
}