import { describe, expect, it, vi } from 'vitest';
import { handleFacebookApi } from './handlers';
import { isAllowedFbCdnUrl, sanitizeFacebookLink, validateMediaKey } from './security';
import { fetchAllowedImage, mirrorImageToR2 } from './mirror';
import { normalizePost } from './facebook-api';
import { isFacebookConfigured, syncFacebookContent } from './sync';
import type { Env } from './env';
import { KV_POSTS_KEY } from './env';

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
    const res = await handleFacebookApi(
      new Request('https://x/api/facebook/media/bad%2Fkey'),
      env,
    );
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
    const res = await handleFacebookApi(
      new Request('https://x/api/facebook/media/deadbeef'),
      env,
    );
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
    const fetchImage = vi.fn(async () =>
      new Response('<html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      }),
    );
    const result = await fetchAllowedImage(
      'https://scontent.xx.fbcdn.net/x.jpg',
      fetchImage,
    );
    expect(result).toBeNull();
  });
});

describe('permalink sanitization', () => {
  it('keeps allowed facebook links only', () => {
    expect(normalizePost({
      id: '1',
      created_time: '2025-01-01T00:00:00Z',
      permalink_url: 'https://www.facebook.com/page/posts/1',
    })?.permalinkUrl).toBe('https://www.facebook.com/page/posts/1');
    expect(normalizePost({
      id: '2',
      created_time: '2025-01-01T00:00:00Z',
      permalink_url: 'https://evil.example/phish',
    })?.permalinkUrl).toBeUndefined();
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

describe('mirrorImageToR2', () => {
  it('writes mirrored image and returns api path', async () => {
    const put = vi.fn();
    const bucket = { put } as unknown as R2Bucket;
    const bytes = new Uint8Array([1, 2, 3]);
    const fetchImage = vi.fn(async () =>
      new Response(bytes, {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      }),
    );
    const path = await mirrorImageToR2(
      'https://scontent.xx.fbcdn.net/photo.png',
      bucket,
      fetchImage,
    );
    expect(path).toMatch(/^\/api\/facebook\/media\/[a-f0-9]{64}$/);
    expect(put).toHaveBeenCalled();
  });
});