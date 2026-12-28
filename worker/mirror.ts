import { ALLOWED_IMAGE_TYPES, MAX_IMAGE_BYTES } from './env';
import { isAllowedFbCdnUrl, safeContentType } from './security';

export async function hashUrl(url: string): Promise<string> {
  const data = new TextEncoder().encode(url);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digest);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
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

export async function mirrorImageToR2(
  imageUrl: string,
  bucket: R2Bucket,
  fetchImage?: FetchImageFn,
): Promise<string | undefined> {
  const fetched = await fetchAllowedImage(imageUrl, fetchImage);
  if (!fetched) {
    return undefined;
  }
  const key = await hashUrl(imageUrl);
  await bucket.put(key, fetched.bytes, {
    httpMetadata: { contentType: fetched.contentType },
  });
  return `/api/facebook/media/${key}`;
}