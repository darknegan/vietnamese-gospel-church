import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, afterEach, beforeEach } from 'vitest';
import { GalleryComponent } from './gallery.component';

describe('GalleryComponent Facebook photos', () => {
  let fixture: ComponentFixture<GalleryComponent>;
  let httpMock: HttpTestingController;

  afterEach(() => {
    httpMock.verify();
  });

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GalleryComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    fixture = TestBed.createComponent(GalleryComponent);
    httpMock = TestBed.inject(HttpTestingController);
  });

  it('falls back to static church photos when unconfigured', async () => {
    fixture.detectChanges();
    const req = httpMock.expectOne('/api/facebook/photos');
    req.flush({ configured: false, items: [] });
    await fixture.whenStable();
    fixture.detectChanges();
    const imgs = fixture.nativeElement.querySelectorAll('.mosaic img');
    expect(imgs.length).toBeGreaterThan(0);
    expect(imgs[0].getAttribute('src')).toMatch(/assets\//);
    expect(fixture.componentInstance.usingFacebookPhotos()).toBe(false);
  });

  it('uses synced Facebook photos when available', async () => {
    fixture.detectChanges();
    const req = httpMock.expectOne('/api/facebook/photos');
    req.flush({
      configured: true,
      items: [
        {
          id: 'ph1',
          createdTime: '2025-01-01T00:00:00Z',
          imageUrl: '/api/facebook/media/abc123',
          name: 'Baptism',
        },
      ],
    });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.componentInstance.usingFacebookPhotos()).toBe(true);
    const src = fixture.nativeElement.querySelector('.mosaic img')?.getAttribute('src');
    expect(src).toBe('/api/facebook/media/abc123');
  });
});