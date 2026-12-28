import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, afterEach, beforeEach } from 'vitest';
import { HomeComponent } from './home.component';
import { LanguageService } from '../../core/language.service';

describe('HomeComponent Facebook updates', () => {
  let fixture: ComponentFixture<HomeComponent>;
  let httpMock: HttpTestingController;

  afterEach(() => {
    httpMock.verify();
  });

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HomeComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    fixture = TestBed.createComponent(HomeComponent);
    httpMock = TestBed.inject(HttpTestingController);
  });

  it('hides Latest Updates when API returns no posts', async () => {
    fixture.detectChanges();
    const req = httpMock.expectOne('/api/facebook/posts');
    req.flush({ configured: false, items: [] });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="latest-updates"]')).toBeNull();
  });

  it('renders Latest Updates when posts exist (EN)', async () => {
    fixture.detectChanges();
    const req = httpMock.expectOne('/api/facebook/posts');
    req.flush({
      configured: true,
      items: [
        {
          id: 'p1',
          createdTime: '2025-06-15T12:00:00Z',
          message: 'Sunday reminder',
          permalinkUrl: 'https://www.facebook.com/vgc/posts/1',
        },
      ],
    });
    await fixture.whenStable();
    fixture.detectChanges();
    const section = fixture.nativeElement.querySelector('[data-testid="latest-updates"]');
    expect(section).toBeTruthy();
    expect(section.textContent).toContain('Latest updates');
    expect(section.textContent).toContain('Sunday reminder');
  });

  it('renders Vietnamese labels when language is VI', async () => {
    TestBed.inject(LanguageService).set('vi');
    fixture.detectChanges();
    const req = httpMock.expectOne('/api/facebook/posts');
    req.flush({
      configured: true,
      items: [
        {
          id: 'p1',
          createdTime: '2025-06-15T12:00:00Z',
          message: 'Nhắc nhở',
        },
      ],
    });
    await fixture.whenStable();
    fixture.detectChanges();
    const section = fixture.nativeElement.querySelector('[data-testid="latest-updates"]');
    expect(section.textContent).toContain('Tin tức mới nhất');
  });
});