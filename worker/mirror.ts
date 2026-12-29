import { ALLOWED_IMAGE_TYPES, MAX_IMAGE_BYTES, MEDIA_KEY_REGEX } from './env';
import type { ExternalRequestBudget } from './budget';
import { isAllowedFbCdnUrl, safeContentType } from './security';

export type MediaEntityKind = 'post' | 'photo';

/** Stable R2 object key from a Facebook post or photo id (CDN query strings may change). */
export function mediaKeyForEntity(kind: MediaEntityKind, entityId: string): string | undefined {
  const suffix = entityId.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  if (!suffix) {
    return undefined;
  }
  const key = `${kind === 'post' ? 'p' : 'h'}.${suffix}`;
  return MEDIA_KEY_REGEX.test(key) ? key : undefined;
}

export function mediaPathForKey(key: string): string {
  return `/api/facebook/media/${key}`;
}

export function mirroredPathFromItem(imageUrl: string | undefined): string | undefined {
  if (!imageUrl?.startsWith('/api/facebook/media/')) {
    return undefined;
  }
  const key = imageUrl.slice('/api/facebook/media/'.length);
  return MEDIA_KEY_REGEX.test(key) ? imageUrl : undefined;
}

export type FetchImageFn = (url: string) => Promise<Response>;

/** workerd supports only `follow` and `manual` for redirect; use manual and reject 3xx. */
export const CDN_IMAGE_FETCH_INIT: RequestInit = {
  redirect: 'manual',
  cf: { cacheEverything: true },
};

const defaultFetchImage: FetchImageFn = (url) => fetch(url, CDN_IMAGE_FETCH_INIT);

function isRedirectStatus(status: number): boolean {
  return status >= 300 && status < 400;
}

export async function fetchAllowedImage(
  url: string,
  fetchImage: FetchImageFn = defaultFetchImage,
): Promise<{ bytes: ArrayBuffer; contentType: string } | null> {
  if (!isAllowedFbCdnUrl(url)) {
    return null;
  }
  let response: Response;
  try {
    response = await fetchImage(url);
  } catch {
    return null;
  }
  if (isRedirectStatus(response.status) || !response.ok) {
    return null;
  }
  const contentType = safeContentType(response.headers.get('Content-Type'));
  if (!contentType || !ALLOWED_IMAGE_TYPES.has(contentType)) {
    return null;
  }
  const buf = await response.arrayBuffer();
  if (buf.byteLength > MAX_IMAGE_BYTES) {
    return null;
  }
  return { bytes: buf, contentType };
}

export type MirrorImageResult =
  | { status: 'mirrored'; path: string }
  | { status: 'existing'; path: string }
  | { status: 'deferred'; reason: 'budget' }
  | { status: 'failed'; reason: 'fetch' | 'invalid_key' | 'allowlist' | 'r2' };

export async function mirrorImageForEntity(
  kind: MediaEntityKind,
  entityId: string,
  imageUrl: string,
  bucket: R2Bucket,
  options: {
    fetchImage?: FetchImageFn;
    budget?: ExternalRequestBudget;
  } = {},
): Promise<MirrorImageResult> {
  const key = mediaKeyForEntity(kind, entityId);
  if (!key) {
    return { status: 'failed', reason: 'invalid_key' };
  }
  const path = mediaPathForKey(key);

  let head: R2Object | null;
  try {
    head = await bucket.head(key);
  } catch {
    return { status: 'failed', reason: 'r2' };
  }
  if (head) {
    return { status: 'existing', path };
  }

  if (!isAllowedFbCdnUrl(imageUrl)) {
    return { status: 'failed', reason: 'allowlist' };
  }

  if (options.budget) {
    if (options.budget.remaining < 1) {
      return { status: 'deferred', reason: 'budget' };
    }
    if (!options.budget.tryConsume(1)) {
      return { status: 'deferred', reason: 'budget' };
    }
  }

  const fetchImage = options.fetchImage ?? defaultFetchImage;
  const fetched = await fetchAllowedImage(imageUrl, fetchImage);
  if (!fetched) {
    return { status: 'failed', reason: 'fetch' };
  }

  try {
    await bucket.put(key, fetched.bytes, {
      httpMetadata: { contentType: fetched.contentType },
    });
  } catch {
    return { status: 'failed', reason: 'r2' };
  }
  return { status: 'mirrored', path };
}
