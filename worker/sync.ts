import type { Env } from './env';
import { KV_MIRROR_STATS_KEY, KV_PHOTOS_KEY, KV_POSTS_KEY } from './env';
import {
  ExternalRequestBudget,
  MAX_MIRROR_FAIL_ATTEMPTS,
  SYNC_EXTERNAL_SUBREQUEST_BUDGET,
  wrapExternalFetch,
} from './budget';
import { fetchNormalizedPhotos, fetchNormalizedPosts, MetaApiError } from './facebook-api';
import {
  type FetchImageFn,
  type MediaEntityKind,
  mediaKeyForEntity,
  mirrorImageForEntity,
  mirroredPathFromItem,
} from './mirror';
import type { NormalizedPhoto, NormalizedPost, SnapshotPayload } from './types';
import { isAllowedFbCdnUrl, isValidPageId } from './security';

export function isFacebookConfigured(env: Env): boolean {
  return Boolean(env.FB_PAGE_TOKEN && env.FB_PAGE_ID && env.FB_CACHE && env.FB_MEDIA);
}

interface MirrorStatsPayload {
  failures: Record<string, number>;
}

function entityStatsKey(kind: MediaEntityKind, entityId: string): string {
  return `${kind}:${entityId}`;
}

async function readMirrorStats(kv: KVNamespace): Promise<MirrorStatsPayload> {
  const raw = await kv.get(KV_MIRROR_STATS_KEY, 'json');
  if (!raw || typeof raw !== 'object') {
    return { failures: {} };
  }
  const payload = raw as MirrorStatsPayload;
  if (!payload.failures || typeof payload.failures !== 'object') {
    return { failures: {} };
  }
  return payload;
}

async function writeMirrorStatsIfChanged(
  kv: KVNamespace,
  previous: MirrorStatsPayload,
  next: MirrorStatsPayload,
): Promise<void> {
  if (JSON.stringify(previous.failures) === JSON.stringify(next.failures)) {
    return;
  }
  await kv.put(KV_MIRROR_STATS_KEY, JSON.stringify(next));
}

type MirrorQueueItem =
  | { kind: 'post'; item: NormalizedPost; cdnUrl: string }
  | { kind: 'photo'; item: NormalizedPhoto; cdnUrl: string };

function pickMirroredUrl(
  kind: MediaEntityKind,
  entityId: string,
  previous: NormalizedPost | NormalizedPhoto | undefined,
): string | undefined {
  if (!previous || previous.id !== entityId) {
    return undefined;
  }
  const prevPath = mirroredPathFromItem(previous.imageUrl);
  if (!prevPath) {
    return undefined;
  }
  const expectedKey = mediaKeyForEntity(kind, entityId);
  const prevKey = prevPath.slice('/api/facebook/media/'.length);
  if (expectedKey && prevKey === expectedKey) {
    return prevPath;
  }
  return undefined;
}

async function resolvePostImage(
  post: NormalizedPost,
  bucket: R2Bucket,
  budget: ExternalRequestBudget,
  fetchImage: FetchImageFn | undefined,
  failCounts: Record<string, number>,
  previous: NormalizedPost | undefined,
): Promise<NormalizedPost> {
  if (!post.imageUrl) {
    return post;
  }

  const reused = pickMirroredUrl('post', post.id, previous);
  if (reused) {
    return { ...post, imageUrl: reused };
  }

  const statsKey = entityStatsKey('post', post.id);
  const failCount = failCounts[statsKey] ?? 0;
  const skipFetch = failCount >= MAX_MIRROR_FAIL_ATTEMPTS;

  const result = await mirrorImageForEntity('post', post.id, post.imageUrl, bucket, {
    fetchImage,
    budget,
    skipFetch,
  });

  switch (result.status) {
    case 'mirrored':
    case 'existing':
      delete failCounts[statsKey];
      return { ...post, imageUrl: result.path };
    case 'deferred':
      if (reused) {
        return { ...post, imageUrl: reused };
      }
      console.warn(`facebook-sync: mirror deferred entity=post:${post.id} reason=${result.reason}`);
      return { ...post, imageUrl: undefined };
    case 'failed':
      failCounts[statsKey] = failCount + 1;
      console.warn(`facebook-sync: mirror failed entity=post:${post.id} reason=${result.reason}`);
      if (reused) {
        return { ...post, imageUrl: reused };
      }
      return { ...post, imageUrl: undefined };
  }
}

async function resolvePhotoImage(
  photo: NormalizedPhoto,
  bucket: R2Bucket,
  budget: ExternalRequestBudget,
  fetchImage: FetchImageFn | undefined,
  failCounts: Record<string, number>,
  previous: NormalizedPhoto | undefined,
): Promise<NormalizedPhoto | null> {
  const reused = pickMirroredUrl('photo', photo.id, previous);

  const statsKey = entityStatsKey('photo', photo.id);
  const failCount = failCounts[statsKey] ?? 0;
  const skipFetch = failCount >= MAX_MIRROR_FAIL_ATTEMPTS;

  const result = await mirrorImageForEntity('photo', photo.id, photo.imageUrl, bucket, {
    fetchImage,
    budget,
    skipFetch,
  });

  switch (result.status) {
    case 'mirrored':
    case 'existing':
      delete failCounts[statsKey];
      return { ...photo, imageUrl: result.path };
    case 'deferred':
      if (reused) {
        return { ...photo, imageUrl: reused };
      }
      console.warn(
        `facebook-sync: mirror deferred entity=photo:${photo.id} reason=${result.reason}`,
      );
      return { ...photo, imageUrl: photo.imageUrl };
    case 'failed':
      failCounts[statsKey] = failCount + 1;
      console.warn(`facebook-sync: mirror failed entity=photo:${photo.id} reason=${result.reason}`);
      if (reused) {
        return { ...photo, imageUrl: reused };
      }
      return { ...photo, imageUrl: photo.imageUrl };
  }
}

function buildMirrorQueue(
  posts: NormalizedPost[],
  photos: NormalizedPhoto[],
  failCounts: Record<string, number>,
  prevPosts: Map<string, NormalizedPost>,
  prevPhotos: Map<string, NormalizedPhoto>,
): MirrorQueueItem[] {
  const queue: MirrorQueueItem[] = [];

  const needsMirror = (
    kind: MediaEntityKind,
    id: string,
    cdnUrl: string,
    prev?: { imageUrl?: string },
  ) => {
    if (mirroredPathFromItem(prev?.imageUrl)) {
      return false;
    }
    const statsKey = entityStatsKey(kind, id);
    if ((failCounts[statsKey] ?? 0) >= MAX_MIRROR_FAIL_ATTEMPTS) {
      return false;
    }
    return isAllowedFbCdnUrl(cdnUrl);
  };

  for (const post of posts) {
    if (!post.imageUrl) {
      continue;
    }
    if (!needsMirror('post', post.id, post.imageUrl, prevPosts.get(post.id))) {
      continue;
    }
    queue.push({ kind: 'post', item: post, cdnUrl: post.imageUrl });
  }
  for (const photo of photos) {
    if (!needsMirror('photo', photo.id, photo.imageUrl, prevPhotos.get(photo.id))) {
      continue;
    }
    queue.push({ kind: 'photo', item: photo, cdnUrl: photo.imageUrl });
  }

  return queue;
}

async function rewritePostImages(
  posts: NormalizedPost[],
  env: Env,
  budget: ExternalRequestBudget,
  fetchImage: FetchImageFn | undefined,
  failCounts: Record<string, number>,
  prevPosts: Map<string, NormalizedPost>,
): Promise<NormalizedPost[]> {
  const bucket = env.FB_MEDIA!;
  const out: NormalizedPost[] = [];
  for (const post of posts) {
    out.push(
      await resolvePostImage(post, bucket, budget, fetchImage, failCounts, prevPosts.get(post.id)),
    );
  }
  return out;
}

async function rewritePhotoImages(
  photos: NormalizedPhoto[],
  env: Env,
  budget: ExternalRequestBudget,
  fetchImage: FetchImageFn | undefined,
  failCounts: Record<string, number>,
  prevPhotos: Map<string, NormalizedPhoto>,
): Promise<NormalizedPhoto[]> {
  const bucket = env.FB_MEDIA!;
  const out: NormalizedPhoto[] = [];
  for (const photo of photos) {
    const resolved = await resolvePhotoImage(
      photo,
      bucket,
      budget,
      fetchImage,
      failCounts,
      prevPhotos.get(photo.id),
    );
    if (resolved) {
      out.push(resolved);
    }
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

  const budget = new ExternalRequestBudget();
  const externalFetch = wrapExternalFetch(fetchImpl, budget);

  const prevPostsSnapshot = await readSnapshot<NormalizedPost>(kv, KV_POSTS_KEY);
  const prevPhotosSnapshot = await readSnapshot<NormalizedPhoto>(kv, KV_PHOTOS_KEY);
  const prevPosts = new Map((prevPostsSnapshot?.items ?? []).map((p) => [p.id, p]));
  const prevPhotos = new Map((prevPhotosSnapshot?.items ?? []).map((p) => [p.id, p]));

  const mirrorStats = await readMirrorStats(kv);
  const failCounts = { ...mirrorStats.failures };

  try {
    const [rawPosts, rawPhotos] = await Promise.all([
      fetchNormalizedPosts(pageId, token, externalFetch),
      fetchNormalizedPhotos(pageId, token, externalFetch),
    ]);

    const queue = buildMirrorQueue(rawPosts, rawPhotos, failCounts, prevPosts, prevPhotos);
    if (budget.remaining === 0 && queue.length > 0) {
      console.warn(
        `facebook-sync: graph fetch used full external budget; ${queue.length} images deferred`,
      );
    }

    const posts = await rewritePostImages(
      rawPosts,
      env,
      budget,
      fetchImage,
      failCounts,
      prevPosts,
    );
    const photos = await rewritePhotoImages(
      rawPhotos,
      env,
      budget,
      fetchImage,
      failCounts,
      prevPhotos,
    );

    await Promise.all([
      writeSnapshot(kv, KV_POSTS_KEY, posts),
      writeSnapshot(kv, KV_PHOTOS_KEY, photos),
      writeMirrorStatsIfChanged(kv, mirrorStats, { failures: failCounts }),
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

/** Exported for tests: max new CDN image downloads per cron invocation after Graph paging. */
export function maxImageDownloadsPerSync(graphPagesFetched: number): number {
  return Math.max(0, SYNC_EXTERNAL_SUBREQUEST_BUDGET - graphPagesFetched);
}