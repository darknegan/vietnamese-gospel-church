import { describe, expect, it, vi } from 'vitest';
import { handleFacebookApi } from './handlers';
import { isAllowedFbCdnUrl, sanitizeFacebookLink, validateMediaKey } from './security';
import { ExternalRequestBudget, SYNC_EXTERNAL_SUBREQUEST_BUDGET } from './budget';
import { fetchAllowedImage, mediaKeyForEntity, mirrorImageForEntity } from './mirror';
import { normalizePost } from './facebook-api';
import {
  isFacebookConfigured,
  maxImageDownloadsPerSync,
  snapshotHasOnlyMirroredImageUrls,
  syncFacebookContent,
} from './sync';
import type { Env } from './env';
import { KV_PHOTOS_KEY, KV_POSTS_KEY } from './env';
import type { NormalizedPhoto, NormalizedPost } from './types';

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    ASSETS: { fetch: vi.fn() } as unknown as Fetcher,
    ...overrides,
  };
}

describe('isFacebookConfigured', () => {
  it('requires token, page id, KV, and R2', () => {
    expect(isFacebookConfigured(makeEnv())).toBe(false);
    expect(
      isFacebookConfigured(
        makeEnv({
          FB_PAGE_TOKEN: 'tok',
          FB_PAGE_ID: '123',
          FB_CACHE: {} as KVNamespace,
          FB_MEDIA: {} as R2Bucket,
        }),
      ),
    ).toBe(true);
  });
});

describe('unconfigured list endpoints', () => {
  it('returns 200 with empty items for posts', async () => {
    const res = await handleFacebookApi(new Request('https://x/api/facebook/posts'), makeEnv());
    expect(res?.status).toBe(200);
    const body = await res!.json();
    expect(body).toEqual({ configured: false, items: [] });
  });

  it('returns 405 for POST', async () => {
    const res = await handleFacebookApi(
      new Request('https://x/api/facebook/posts', { method: 'POST' }),
      makeEnv(),
    );
    expect(res?.status).toBe(405);
  });
});

describe('configured KV reads', () => {
  it('returns posts snapshot from KV', async () => {
    const kv = {
      get: vi.fn(async (key: string) => {
        if (key === KV_POSTS_KEY) {
          return {
            items: [{ id: '1', createdTime: '2025-01-01T00:00:00Z', message: 'Hi' }],
            fetchedAt: '2025-01-02T00:00:00Z',
          };
        }
        return null;
      }),
    } as unknown as KVNamespace;
    const env = makeEnv({
      FB_PAGE_TOKEN: 'tok',
      FB_PAGE_ID: 'page',
      FB_CACHE: kv,
      FB_MEDIA: {} as R2Bucket,
    });
    const res = await handleFacebookApi(new Request('https://x/api/facebook/posts'), env);
    const body = await res!.json();
    expect(body.configured).toBe(true);
    expect(body.items).toHaveLength(1);
    expect(body.fetchedAt).toBe('2025-01-02T00:00:00Z');
  });
});

describe('media endpoint', () => {
  it('rejects invalid keys', async () => {
    const env = makeEnv({
      FB_PAGE_TOKEN: 't',
      FB_PAGE_ID: 'p',
      FB_CACHE: {} as KVNamespace,
      FB_MEDIA: { get: vi.fn() } as unknown as R2Bucket,
    });
    const res = await handleFacebookApi(new Request('https://x/api/facebook/media/bad%2Fkey'), env);
    expect(res?.status).toBe(400);
  });

  it('returns 404 when unconfigured', async () => {
    const res = await handleFacebookApi(
      new Request('https://x/api/facebook/media/abc123'),
      makeEnv(),
    );
    expect(res?.status).toBe(404);
  });

  it('sets nosniff and image content-type', async () => {
    const r2 = {
      get: vi.fn(async () => ({
        body: new ReadableStream(),
        httpMetadata: { contentType: 'image/jpeg' },
      })),
    } as unknown as R2Bucket;
    const env = makeEnv({
      FB_PAGE_TOKEN: 't',
      FB_PAGE_ID: 'page',
      FB_CACHE: {} as KVNamespace,
      FB_MEDIA: r2,
    });
    const res = await handleFacebookApi(new Request('https://x/api/facebook/media/deadbeef'), env);
    expect(res?.status).toBe(200);
    expect(res?.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res?.headers.get('Content-Type')).toBe('image/jpeg');
    expect(res?.headers.get('Cache-Control')).toContain('immutable');
  });
});

describe('SSRF allowlist', () => {
  it('allows facebook CDN hosts only', () => {
    expect(isAllowedFbCdnUrl('https://scontent.xx.fbcdn.net/v/image.jpg')).toBe(true);
    expect(isAllowedFbCdnUrl('https://evil.com/x')).toBe(false);
    expect(isAllowedFbCdnUrl('http://scontent.xx.fbcdn.net/x')).toBe(false);
    expect(isAllowedFbCdnUrl('https://scontent.xx.fbcdn.net:8443/x')).toBe(false);
  });

  it('rejects disallowed image fetch targets', async () => {
    const result = await fetchAllowedImage('https://example.com/x.jpg');
    expect(result).toBeNull();
  });

  it('rejects non-image content types', async () => {
    const fetchImage = vi.fn(
      async () =>
        new Response('<html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        }),
    );
    const result = await fetchAllowedImage('https://scontent.xx.fbcdn.net/x.jpg', fetchImage);
    expect(result).toBeNull();
  });

  it('rejects CDN redirect responses without consuming a successful fetch', async () => {
    const fetchImage = vi.fn(async () => new Response(null, { status: 302 }));
    const result = await fetchAllowedImage('https://scontent.xx.fbcdn.net/x.jpg', fetchImage);
    expect(result).toBeNull();
    expect(fetchImage).toHaveBeenCalledOnce();
  });
});

describe('permalink sanitization', () => {
  it('keeps allowed facebook links only', () => {
    expect(
      normalizePost({
        id: '1',
        created_time: '2025-01-01T00:00:00Z',
        permalink_url: 'https://www.facebook.com/page/posts/1',
      })?.permalinkUrl,
    ).toBe('https://www.facebook.com/page/posts/1');
    expect(
      normalizePost({
        id: '2',
        created_time: '2025-01-01T00:00:00Z',
        permalink_url: 'https://evil.example/phish',
      })?.permalinkUrl,
    ).toBeUndefined();
  });

  it('sanitizeFacebookLink drops http and unknown hosts', () => {
    expect(sanitizeFacebookLink('https://m.facebook.com/x')).toBe('https://m.facebook.com/x');
    expect(sanitizeFacebookLink('http://facebook.com/x')).toBeUndefined();
  });
});

describe('validateMediaKey', () => {
  it('matches strict pattern', () => {
    expect(validateMediaKey('abc-123_')).toBe(true);
    expect(validateMediaKey('../etc')).toBe(false);
  });
});

describe('sync retains last good snapshot on Meta API error', () => {
  it('does not overwrite KV when Graph API fails', async () => {
    const put = vi.fn();
    const kv = { get: vi.fn(), put } as unknown as KVNamespace;
    const env = makeEnv({
      FB_PAGE_TOKEN: 'tok',
      FB_PAGE_ID: 'page123',
      FB_CACHE: kv,
      FB_MEDIA: { put: vi.fn() } as unknown as R2Bucket,
    });
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 500 }));
    await syncFacebookContent(env, fetchImpl);
    expect(put).not.toHaveBeenCalled();
  });
});

describe('mediaKeyForEntity', () => {
  it('uses stable keys compatible with validateMediaKey', () => {
    const key = mediaKeyForEntity('post', '12345_67890');
    expect(key).toBe('p.12345_67890');
    expect(validateMediaKey(key!)).toBe(true);
  });
});

describe('mirrorImageForEntity', () => {
  it('writes mirrored image and returns api path', async () => {
    const put = vi.fn();
    const bucket = { head: vi.fn(async () => null), put } as unknown as R2Bucket;
    const bytes = new Uint8Array([1, 2, 3]);
    const fetchImage = vi.fn(
      async () =>
        new Response(bytes, {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        }),
    );
    const result = await mirrorImageForEntity(
      'photo',
      '42',
      'https://scontent.xx.fbcdn.net/photo.png',
      bucket,
      { fetchImage },
    );
    expect(result).toEqual({ status: 'mirrored', path: '/api/facebook/media/h.42' });
    expect(put).toHaveBeenCalled();
  });

  it('reuses R2 object without fetching CDN', async () => {
    const head = vi.fn(async () => ({ size: 10 }));
    const bucket = { head, put: vi.fn() } as unknown as R2Bucket;
    const fetchImage = vi.fn();
    const budget = new ExternalRequestBudget(5);

    const result = await mirrorImageForEntity(
      'photo',
      '99',
      'https://scontent.xx.fbcdn.net/a.jpg?sig=1',
      bucket,
      { fetchImage, budget },
    );

    expect(result).toEqual({ status: 'existing', path: '/api/facebook/media/h.99' });
    expect(fetchImage).not.toHaveBeenCalled();
    expect(budget.usedCount).toBe(0);
  });

  it('respects external request budget for CDN fetches', async () => {
    const bucket = {
      head: vi.fn(async () => null),
      put: vi.fn(),
    } as unknown as R2Bucket;
    const budget = new ExternalRequestBudget(0);
    const fetchImage = vi.fn();

    const result = await mirrorImageForEntity(
      'post',
      '1',
      'https://scontent.xx.fbcdn.net/x.jpg',
      bucket,
      { fetchImage, budget },
    );

    expect(result).toEqual({ status: 'deferred', reason: 'budget' });
    expect(fetchImage).not.toHaveBeenCalled();
  });

  it('treats R2 head failure as a per-image failure', async () => {
    const bucket = {
      head: vi.fn(async () => {
        throw new Error('r2 down');
      }),
      put: vi.fn(),
    } as unknown as R2Bucket;

    const result = await mirrorImageForEntity(
      'post',
      '1',
      'https://scontent.xx.fbcdn.net/x.jpg',
      bucket,
    );

    expect(result).toEqual({ status: 'failed', reason: 'r2' });
  });
});

describe('ExternalRequestBudget', () => {
  it('tracks consumption up to the sync cap', () => {
    const budget = new ExternalRequestBudget(SYNC_EXTERNAL_SUBREQUEST_BUDGET);
    expect(budget.remaining).toBe(45);
    expect(budget.tryConsume(10)).toBe(true);
    expect(maxImageDownloadsPerSync(10)).toBe(35);
    expect(budget.tryConsume(36)).toBe(false);
  });
});

describe('syncFacebookContent mirroring', () => {
  const cdn = (suffix: string) => `https://scontent.xx.fbcdn.net/${suffix}`;

  function graphPage(data: unknown[]) {
    return { data };
  }

  function makeSyncEnv(kvStore: Record<string, unknown>, r2Keys: Set<string>) {
    const kvPut = vi.fn(async (key: string, value: string) => {
      kvStore[key] = JSON.parse(value);
    });
    const kv = {
      get: vi.fn(async (key: string, type?: string) => {
        const val = kvStore[key];
        if (val === undefined) {
          return null;
        }
        return type === 'json' ? val : JSON.stringify(val);
      }),
      put: kvPut,
    } as unknown as KVNamespace;
    const r2 = {
      head: vi.fn(async (key: string) => (r2Keys.has(key) ? { size: 1 } : null)),
      put: vi.fn(async (key: string) => {
        r2Keys.add(key);
      }),
    } as unknown as R2Bucket;
    return { kv, r2, kvPut };
  }

  function itemsFromStore(kvStore: Record<string, unknown>) {
    const posts = (kvStore[KV_POSTS_KEY] as { items: NormalizedPost[] } | undefined)?.items ?? [];
    const photos =
      (kvStore[KV_PHOTOS_KEY] as { items: NormalizedPhoto[] } | undefined)?.items ?? [];
    return { posts, photos };
  }

  it('reuses mirrored URLs when CDN signatures change between runs', async () => {
    const kvStore: Record<string, unknown> = {
      [KV_POSTS_KEY]: {
        items: [
          {
            id: 'post1',
            createdTime: '2025-01-01T00:00:00Z',
            imageUrl: '/api/facebook/media/p.post1',
          },
        ],
        fetchedAt: '2025-01-01T00:00:00Z',
      },
    };
    const r2Keys = new Set(['p.post1']);
    const { kv, r2 } = makeSyncEnv(kvStore, r2Keys);

    const env = makeEnv({
      FB_PAGE_TOKEN: 'tok',
      FB_PAGE_ID: 'page',
      FB_CACHE: kv,
      FB_MEDIA: r2,
    });

    const fetchImpl = vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.includes('/posts')) {
        return new Response(
          JSON.stringify(
            graphPage([
              {
                id: 'post1',
                created_time: '2025-01-01T00:00:00Z',
                full_picture: cdn('new-signature.jpg?oh=changed'),
              },
            ]),
          ),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify(graphPage([])), { status: 200 });
    });
    const fetchImage = vi.fn();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await syncFacebookContent(env, fetchImpl, fetchImage);

    const { posts } = itemsFromStore(kvStore);
    expect(posts[0].imageUrl).toBe('/api/facebook/media/p.post1');
    expect(fetchImage).not.toHaveBeenCalled();
    expect(r2.head).not.toHaveBeenCalled();
    expect(snapshotHasOnlyMirroredImageUrls(posts, [])).toBe(true);
    warnSpy.mockRestore();
  });

  it('reuses prior snapshot for photos before R2 head', async () => {
    const kvStore: Record<string, unknown> = {
      [KV_PHOTOS_KEY]: {
        items: [
          {
            id: 'ph1',
            createdTime: '2025-01-01T00:00:00Z',
            imageUrl: '/api/facebook/media/h.ph1',
          },
        ],
        fetchedAt: '2025-01-01T00:00:00Z',
      },
    };
    const r2Keys = new Set<string>();
    const { kv, r2 } = makeSyncEnv(kvStore, r2Keys);

    const env = makeEnv({
      FB_PAGE_TOKEN: 'tok',
      FB_PAGE_ID: 'page',
      FB_CACHE: kv,
      FB_MEDIA: r2,
    });

    const fetchImpl = vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.includes('/photos')) {
        return new Response(
          JSON.stringify(
            graphPage([
              {
                id: 'ph1',
                created_time: '2025-01-01T00:00:00Z',
                images: [{ source: cdn('rotated.jpg?sig=new'), width: 100, height: 100 }],
              },
            ]),
          ),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify(graphPage([])), { status: 200 });
    });

    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await syncFacebookContent(env, fetchImpl);

    const { photos } = itemsFromStore(kvStore);
    expect(photos).toHaveLength(1);
    expect(photos[0].imageUrl).toBe('/api/facebook/media/h.ph1');
    expect(r2.head).not.toHaveBeenCalled();
  });

  it('never writes external CDN image URLs into KV snapshots', async () => {
    const kvStore: Record<string, unknown> = {};
    const r2Keys = new Set<string>();
    const { kv, r2 } = makeSyncEnv(kvStore, r2Keys);

    const env = makeEnv({
      FB_PAGE_TOKEN: 'tok',
      FB_PAGE_ID: 'page',
      FB_CACHE: kv,
      FB_MEDIA: r2,
    });

    const postIds = Array.from({ length: 50 }, (_, i) => `post${i}`);
    const photoIds = ['ph1', 'ph2'];

    const fetchImpl = vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.includes('/posts')) {
        return new Response(
          JSON.stringify(
            graphPage(
              postIds.map((id) => ({
                id,
                created_time: '2025-01-01T00:00:00Z',
                full_picture: cdn(`${id}.jpg`),
              })),
            ),
          ),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify(
          graphPage(
            photoIds.map((id) => ({
              id,
              created_time: '2025-01-01T00:00:00Z',
              images: [{ source: cdn(`${id}.jpg`), width: 10, height: 10 }],
            })),
          ),
        ),
        { status: 200 },
      );
    });

    const fetchImage = vi.fn(
      async () =>
        new Response(new Uint8Array([1]), {
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        }),
    );

    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await syncFacebookContent(env, fetchImpl, fetchImage);

    const { posts, photos } = itemsFromStore(kvStore);
    expect(snapshotHasOnlyMirroredImageUrls(posts, photos)).toBe(true);
    const snapshotJson = JSON.stringify(kvStore);
    expect(snapshotJson).not.toContain('fbcdn.net');
    expect(posts.some((p) => !p.imageUrl)).toBe(true);
  });

  it('backfills images across multiple runs within the request budget', async () => {
    const kvStore: Record<string, unknown> = {};
    const r2Keys = new Set<string>();
    const { kv, r2 } = makeSyncEnv(kvStore, r2Keys);

    const env = makeEnv({
      FB_PAGE_TOKEN: 'tok',
      FB_PAGE_ID: 'page',
      FB_CACHE: kv,
      FB_MEDIA: r2,
    });

    const postIds = Array.from({ length: 50 }, (_, i) => `post${i}`);
    const fetchImpl = vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.includes('/posts')) {
        return new Response(
          JSON.stringify(
            graphPage(
              postIds.map((id) => ({
                id,
                created_time: '2025-01-01T00:00:00Z',
                full_picture: cdn(`${id}.jpg`),
              })),
            ),
          ),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify(graphPage([])), { status: 200 });
    });

    const fetchesPerRun: number[] = [];
    let imageFetches = 0;
    const fetchImage = vi.fn(async () => {
      imageFetches += 1;
      return new Response(new Uint8Array([1]), {
        status: 200,
        headers: { 'Content-Type': 'image/jpeg' },
      });
    });

    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await syncFacebookContent(env, fetchImpl, fetchImage);
    fetchesPerRun.push(imageFetches);
    const { posts: posts1 } = itemsFromStore(kvStore);
    const run1Mirrored = posts1.filter((p) =>
      p.imageUrl?.startsWith('/api/facebook/media/'),
    ).length;

    imageFetches = 0;
    await syncFacebookContent(env, fetchImpl, fetchImage);
    fetchesPerRun.push(imageFetches);
    const { posts: posts2, photos: photos2 } = itemsFromStore(kvStore);
    const run2Mirrored = posts2.filter((p) =>
      p.imageUrl?.startsWith('/api/facebook/media/'),
    ).length;

    expect(fetchesPerRun[0]).toBeLessThanOrEqual(maxImageDownloadsPerSync(2));
    expect(fetchesPerRun[1]).toBeLessThanOrEqual(maxImageDownloadsPerSync(2));
    expect(run1Mirrored).toBeLessThan(50);
    expect(run2Mirrored).toBe(50);
    expect(snapshotHasOnlyMirroredImageUrls(posts2, photos2)).toBe(true);
  });

  it('interleaves post and photo downloads under a shared budget', async () => {
    const kvStore: Record<string, unknown> = {};
    const r2Keys = new Set<string>();
    const { kv, r2 } = makeSyncEnv(kvStore, r2Keys);

    const env = makeEnv({
      FB_PAGE_TOKEN: 'tok',
      FB_PAGE_ID: 'page',
      FB_CACHE: kv,
      FB_MEDIA: r2,
    });

    const postIds = Array.from({ length: 30 }, (_, i) => `post${i}`);
    const photoIds = Array.from({ length: 30 }, (_, i) => `ph${i}`);

    const fetchImpl = vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.includes('/posts')) {
        return new Response(
          JSON.stringify(
            graphPage(
              postIds.map((id) => ({
                id,
                created_time: '2025-01-01T00:00:00Z',
                full_picture: cdn(`${id}.jpg`),
              })),
            ),
          ),
          { status: 200 },
        );
      }
      if (u.includes('/photos')) {
        return new Response(
          JSON.stringify(
            graphPage(
              photoIds.map((id) => ({
                id,
                created_time: '2025-01-01T00:00:00Z',
                images: [{ source: cdn(`${id}.jpg`), width: 10, height: 10 }],
              })),
            ),
          ),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify(graphPage([])), { status: 200 });
    });

    const order: string[] = [];
    const fetchImage = vi.fn(async (url: string) => {
      order.push(String(url).includes('post') ? 'post' : 'photo');
      return new Response(new Uint8Array([1]), {
        status: 200,
        headers: { 'Content-Type': 'image/jpeg' },
      });
    });

    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await syncFacebookContent(env, fetchImpl, fetchImage);

    const postDownloads = order.filter((x) => x === 'post').length;
    const photoDownloads = order.filter((x) => x === 'photo').length;
    expect(postDownloads).toBeGreaterThan(0);
    expect(photoDownloads).toBeGreaterThan(0);
  });
});
