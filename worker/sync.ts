import type { Env } from './env';
import { KV_PHOTOS_KEY, KV_POSTS_KEY } from './env';
import { fetchNormalizedPhotos, fetchNormalizedPosts, MetaApiError } from './facebook-api';
import { mirrorImageToR2, type FetchImageFn } from './mirror';
import type { NormalizedPhoto, NormalizedPost, SnapshotPayload } from './types';
import { isValidPageId } from './security';

export function isFacebookConfigured(env: Env): boolean {
  return Boolean(env.FB_PAGE_TOKEN && env.FB_PAGE_ID && env.FB_CACHE && env.FB_MEDIA);
}

async function rewritePostImages(
  posts: NormalizedPost[],
  env: Env,
  fetchImage?: FetchImageFn,
): Promise<NormalizedPost[]> {
  const bucket = env.FB_MEDIA!;
  const out: NormalizedPost[] = [];
  for (const post of posts) {
    if (!post.imageUrl) {
      out.push(post);
      continue;
    }
    const mirrored = await mirrorImageToR2(post.imageUrl, bucket, fetchImage);
    out.push({
      ...post,
      imageUrl: mirrored ?? undefined,
    });
  }
  return out;
}

async function rewritePhotoImages(
  photos: NormalizedPhoto[],
  env: Env,
  fetchImage?: FetchImageFn,
): Promise<NormalizedPhoto[]> {
  const bucket = env.FB_MEDIA!;
  const out: NormalizedPhoto[] = [];
  for (const photo of photos) {
    const mirrored = await mirrorImageToR2(photo.imageUrl, bucket, fetchImage);
    if (!mirrored) {
      continue;
    }
    out.push({ ...photo, imageUrl: mirrored });
  }
  return out;
}

async function readSnapshot<T>(kv: KVNamespace, key: string): Promise<SnapshotPayload<T> | null> {
  const raw = await kv.get(key, 'json');
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const payload = raw as SnapshotPayload<T>;
  if (!Array.isArray(payload.items) || typeof payload.fetchedAt !== 'string') {
    return null;
  }
  return payload;
}

async function writeSnapshot<T>(kv: KVNamespace, key: string, items: T[]): Promise<void> {
  const payload: SnapshotPayload<T> = {
    items,
    fetchedAt: new Date().toISOString(),
  };
  await kv.put(key, JSON.stringify(payload));
}

export async function syncFacebookContent(
  env: Env,
  fetchImpl: typeof fetch = fetch,
  fetchImage?: FetchImageFn,
): Promise<void> {
  if (!isFacebookConfigured(env)) {
    return;
  }
  const token = env.FB_PAGE_TOKEN!;
  const pageId = env.FB_PAGE_ID!;
  if (!isValidPageId(pageId)) {
    return;
  }
  const kv = env.FB_CACHE!;

  try {
    const [rawPosts, rawPhotos] = await Promise.all([
      fetchNormalizedPosts(pageId, token, fetchImpl),
      fetchNormalizedPhotos(pageId, token, fetchImpl),
    ]);
    const [posts, photos] = await Promise.all([
      rewritePostImages(rawPosts, env, fetchImage),
      rewritePhotoImages(rawPhotos, env, fetchImage),
    ]);
    await Promise.all([
      writeSnapshot(kv, KV_POSTS_KEY, posts),
      writeSnapshot(kv, KV_PHOTOS_KEY, photos),
    ]);
  } catch (err) {
    if (err instanceof MetaApiError) {
      return;
    }
    throw err;
  }
}

export async function readPostsSnapshot(env: Env): Promise<SnapshotPayload<NormalizedPost> | null> {
  if (!env.FB_CACHE) {
    return null;
  }
  return readSnapshot<NormalizedPost>(env.FB_CACHE, KV_POSTS_KEY);
}

export async function readPhotosSnapshot(env: Env): Promise<SnapshotPayload<NormalizedPhoto> | null> {
  if (!env.FB_CACHE) {
    return null;
  }
  return readSnapshot<NormalizedPhoto>(env.FB_CACHE, KV_PHOTOS_KEY);
}