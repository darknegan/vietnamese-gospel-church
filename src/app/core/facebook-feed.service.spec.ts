import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, afterEach, beforeEach } from 'vitest';
import { FacebookFeedService } from './facebook-feed.service';

describe('FacebookFeedService', () => {
  let service: FacebookFeedService;
  let httpMock: HttpTestingController;

  afterEach(() => {
    httpMock.verify();
  });

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
    });
    service = TestBed.inject(FacebookFeedService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  it('loads posts from the worker API', () => {
    service.getPosts().subscribe((res) => {
      expect(res.configured).toBe(true);
      expect(res.items).toHaveLength(1);
      expect(res.items[0].message).toBe('Hello');
    });
    const req = httpMock.expectOne('/api/facebook/posts');
    expect(req.request.method).toBe('GET');
    req.flush({
      configured: true,
      items: [{ id: '1', createdTime: '2025-01-01T00:00:00Z', message: 'Hello' }],
    });
  });

  it('falls back when posts request fails', () => {
    service.getPosts().subscribe((res) => {
      expect(res).toEqual({ configured: false, items: [] });
    });
    const req = httpMock.expectOne('/api/facebook/posts');
    req.error(new ProgressEvent('error'));
  });

  it('loads photos from the worker API', () => {
    service.getPhotos().subscribe((res) => {
      expect(res.items[0].imageUrl).toBe('/api/facebook/media/abc');
    });
    const req = httpMock.expectOne('/api/facebook/photos');
    req.flush({
      configured: true,
      items: [
        {
          id: 'p1',
          createdTime: '2025-01-01T00:00:00Z',
          imageUrl: '/api/facebook/media/abc',
        },
      ],
    });
  });
});