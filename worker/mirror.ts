import { ALLOWED_IMAGE_TYPES, MAX_IMAGE_BYTES, MEDIA_KEY_REGEX } from './env';
import type { ExternalRequestBudget } from './budget';
import { isAllowedFbCdnUrl, safeContentType } from './security';

export async function hashUrl(url: string): Promise<string> {
  const data = new TextEncoder().encode(url);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digest);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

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

const defaultFetchImage: FetchImageFn = (url) =>
  fetch(url, { redirect: 'error', cf: { cacheEverything: true } });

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
  if (!response.ok) {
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
  | { status: 'deferred'; reason: 'budget' | 'skipped_failures' }
  | { status: 'failed'; reason: 'fetch' | 'invalid_key' };

export async function mirrorImageForEntity(
  kind: MediaEntityKind,
  entityId: string,
  imageUrl: string,
  bucket: R2Bucket,
  options: {
    fetchImage?: FetchImageFn;
    budget?: ExternalRequestBudget;
    skipFetch?: boolean;
  } = {},
): Promise<MirrorImageResult> {
  const key = mediaKeyForEntity(kind, entityId);
  if (!key) {
    return { status: 'failed', reason: 'invalid_key' };
  }
  const path = mediaPathForKey(key);

  const head = await bucket.head(key);
  if (head) {
    return { status: 'existing', path };
  }

  if (options.skipFetch) {
    return { status: 'deferred', reason: 'skipped_failures' };
  }

  if (options.budget && options.budget.remaining < 1) {
    return { status: 'deferred', reason: 'budget' };
  }

  const fetchImage = options.fetchImage ?? defaultFetchImage;
  const wrappedFetch: FetchImageFn = async (url) => {
    if (options.budget && !options.budget.tryConsume(1)) {
      throw new BudgetMirrorError();
    }
    return fetchImage(url);
  };

  let fetched: { bytes: ArrayBuffer; contentType: string } | null;
  try {
    fetched = await fetchAllowedImage(imageUrl, wrappedFetch);
  } catch (err) {
    if (err instanceof BudgetMirrorError) {
      return { status: 'deferred', reason: 'budget' };
    }
    return { status: 'failed', reason: 'fetch' };
  }

  if (!fetched) {
    return { status: 'failed', reason: 'fetch' };
  }

  await bucket.put(key, fetched.bytes, {
    httpMetadata: { contentType: fetched.contentType },
  });
  return { status: 'mirrored', path };
}

class BudgetMirrorError extends Error {
  constructor() {
    super('budget');
    this.name = 'BudgetMirrorError';
  }
}

/** @deprecated Use mirrorImageForEntity for stable entity keys. */
export async function mirrorImageToR2(
  imageUrl: string,
  bucket: R2Bucket,
  fetchImage?: FetchImageFn,
): Promise<string | undefined> {
  const key = await hashUrl(imageUrl);
  const head = await bucket.head(key);
  if (head) {
    return mediaPathForKey(key);
  }
  const fetched = await fetchAllowedImage(imageUrl, fetchImage);
  if (!fetched) {
    return undefined;
  }
  await bucket.put(key, fetched.bytes, {
    httpMetadata: { contentType: fetched.contentType },
  });
  return mediaPathForKey(key);
}