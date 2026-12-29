import type { Env } from './env';
import { KV_MIRROR_STATS_KEY, KV_PHOTOS_KEY, KV_POSTS_KEY } from './env';
import {
  ExternalRequestBudget,
  SYNC_EXTERNAL_SUBREQUEST_BUDGET,
  wrapExternalFetch,
} from './budget';
import { fetchNormalizedPhotos, fetchNormalizedPosts, MetaApiError } from './facebook-api';
import {
  type FetchImageFn,
  type MediaEntityKind,
  type MirrorImageResult,
  mediaKeyForEntity,
  mirrorImageForEntity,
  mirroredPathFromItem,
} from './mirror';
import type { NormalizedPhoto, NormalizedPost, SnapshotPayload } from './types';
import { isValidPageId } from './security';

export function isFacebookConfigured(env: Env): boolean {
  return Boolean(env.FB_PAGE_TOKEN && env.FB_PAGE_ID && env.FB_CACHE && env.FB_MEDIA);
}

interface MirrorStatsPayload {
  failures: Record<string, number>;
}

interface MirrorRunSummary {
  mirrored: number;
  reused: number;
  deferred: number;
  failed: number;
}

type MirrorWorkItem =
  | { kind: 'post'; post: NormalizedPost; cdnUrl: string; statsKey: string; failCount: number }
  | { kind: 'photo'; photo: NormalizedPhoto; cdnUrl: string; statsKey: string; failCount: number };

function emptySummary(): MirrorRunSummary {
  return { mirrored: 0, reused: 0, deferred: 0, failed: 0 };
}

function entityStatsKey(kind: MediaEntityKind, entityId: string): string {
  return `${kind}:${entityId}`;
}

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

function applyMirrorResult(
  summary: MirrorRunSummary,
  result: MirrorImageResult,
): string | undefined {
  switch (result.status) {
    case 'mirrored':
      summary.mirrored += 1;
      return result.path;
    case 'existing':
      summary.reused += 1;
      return result.path;
    case 'deferred':
      summary.deferred += 1;
      return undefined;
    case 'failed':
      summary.failed += 1;
      return undefined;
  }
}

function interleaveByFailurePriority(
  posts: NormalizedPost[],
  photos: NormalizedPhoto[],
  failCounts: Record<string, number>,
): MirrorWorkItem[] {
  const all: MirrorWorkItem[] = [];

  for (const post of posts) {
    if (!post.imageUrl) {
      continue;
    }
    const statsKey = entityStatsKey('post', post.id);
    all.push({
      kind: 'post',
      post,
      cdnUrl: post.imageUrl,
      statsKey,
      failCount: failCounts[statsKey] ?? 0,
    });
  }

  for (const photo of photos) {
    const statsKey = entityStatsKey('photo', photo.id);
    all.push({
      kind: 'photo',
      photo,
      cdnUrl: photo.imageUrl,
      statsKey,
      failCount: failCounts[statsKey] ?? 0,
    });
  }

  const byFailCount = new Map<number, MirrorWorkItem[]>();
  for (const item of all) {
    const list = byFailCount.get(item.failCount) ?? [];
    list.push(item);
    byFailCount.set(item.failCount, list);
  }

  const merged: MirrorWorkItem[] = [];
  for (const failCount of [...byFailCount.keys()].sort((a, b) => a - b)) {
    const group = byFailCount.get(failCount)!;
    const postGroup = group.filter(
      (g): g is Extract<MirrorWorkItem, { kind: 'post' }> => g.kind === 'post',
    );
    const photoGroup = group.filter(
      (g): g is Extract<MirrorWorkItem, { kind: 'photo' }> => g.kind === 'photo',
    );
    let pi = 0;
    let hi = 0;
    while (pi < postGroup.length || hi < photoGroup.length) {
      if (pi < postGroup.length) {
        merged.push(postGroup[pi]);
        pi += 1;
      }
      if (hi < photoGroup.length) {
        merged.push(photoGroup[hi]);
        hi += 1;
      }
    }
  }
  return merged;
}

function pruneFailureStats(
  failCounts: Record<string, number>,
  activePosts: NormalizedPost[],
  activePhotos: NormalizedPhoto[],
): void {
  const active = new Set<string>();
  for (const post of activePosts) {
    if (post.imageUrl) {
      active.add(entityStatsKey('post', post.id));
    }
  }
  for (const photo of activePhotos) {
    active.add(entityStatsKey('photo', photo.id));
  }
  for (const key of Object.keys(failCounts)) {
    if (!active.has(key)) {
      delete failCounts[key];
    }
  }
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

async function buildMirroredSnapshots(
  rawPosts: NormalizedPost[],
  rawPhotos: NormalizedPhoto[],
  env: Env,
  budget: ExternalRequestBudget,
  fetchImage: FetchImageFn | undefined,
  failCounts: Record<string, number>,
  prevPosts: Map<string, NormalizedPost>,
  prevPhotos: Map<string, NormalizedPhoto>,
): Promise<{ posts: NormalizedPost[]; photos: NormalizedPhoto[]; summary: MirrorRunSummary }> {
  const bucket = env.FB_MEDIA!;
  const summary = emptySummary();
  const postOut = new Map<string, NormalizedPost>();
  const photoOut = new Map<string, NormalizedPhoto>();

  for (const post of rawPosts) {
    if (!post.imageUrl) {
      postOut.set(post.id, post);
      continue;
    }
    const fromSnapshot = pickMirroredUrl('post', post.id, prevPosts.get(post.id));
    if (fromSnapshot) {
      summary.reused += 1;
      postOut.set(post.id, { ...post, imageUrl: fromSnapshot });
    }
  }

  for (const photo of rawPhotos) {
    const fromSnapshot = pickMirroredUrl('photo', photo.id, prevPhotos.get(photo.id));
    if (fromSnapshot) {
      summary.reused += 1;
      photoOut.set(photo.id, { ...photo, imageUrl: fromSnapshot });
    }
  }

  const work = interleaveByFailurePriority(
    rawPosts.filter((p) => p.imageUrl && !postOut.has(p.id)),
    rawPhotos.filter((p) => !photoOut.has(p.id)),
    failCounts,
  );

  for (const item of work) {
    if (item.kind === 'post') {
      const result = await mirrorImageForEntity('post', item.post.id, item.cdnUrl, bucket, {
        fetchImage,
        budget,
      });
      const path = applyMirrorResult(summary, result);
      if (path) {
        delete failCounts[item.statsKey];
        postOut.set(item.post.id, { ...item.post, imageUrl: path });
      } else if (result.status === 'failed' && result.reason !== 'allowlist') {
        failCounts[item.statsKey] = (failCounts[item.statsKey] ?? 0) + 1;
      }
    } else {
      const result = await mirrorImageForEntity('photo', item.photo.id, item.cdnUrl, bucket, {
        fetchImage,
        budget,
      });
      const path = applyMirrorResult(summary, result);
      if (path) {
        delete failCounts[item.statsKey];
        photoOut.set(item.photo.id, { ...item.photo, imageUrl: path });
      } else if (result.status === 'failed' && result.reason !== 'allowlist') {
        failCounts[item.statsKey] = (failCounts[item.statsKey] ?? 0) + 1;
      }
    }
  }

  for (const post of rawPosts) {
    if (postOut.has(post.id)) {
      continue;
    }
    if (!post.imageUrl) {
      postOut.set(post.id, post);
      continue;
    }
    postOut.set(post.id, { ...post, imageUrl: undefined });
  }

  return {
    posts: rawPosts.map((p) => postOut.get(p.id)!),
    photos: rawPhotos
      .map((p) => photoOut.get(p.id))
      .filter((p): p is NormalizedPhoto => p !== undefined),
    summary,
  };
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

    pruneFailureStats(failCounts, rawPosts, rawPhotos);

    const { posts, photos, summary } = await buildMirroredSnapshots(
      rawPosts,
      rawPhotos,
      env,
      budget,
      fetchImage,
      failCounts,
      prevPosts,
      prevPhotos,
    );

    console.warn(
      `facebook-sync: summary mirrored=${summary.mirrored} reused=${summary.reused} deferred=${summary.deferred} failed=${summary.failed}`,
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

export async function readPhotosSnapshot(
  env: Env,
): Promise<SnapshotPayload<NormalizedPhoto> | null> {
  if (!env.FB_CACHE) {
    return null;
  }
  return readSnapshot<NormalizedPhoto>(env.FB_CACHE, KV_PHOTOS_KEY);
}

/** Max new CDN image downloads per cron invocation after Graph paging (tests). */
export function maxImageDownloadsPerSync(graphPagesFetched: number): number {
  return Math.max(0, SYNC_EXTERNAL_SUBREQUEST_BUDGET - graphPagesFetched);
}

export function snapshotHasOnlyMirroredImageUrls(
  posts: NormalizedPost[],
  photos: NormalizedPhoto[],
): boolean {
  for (const post of posts) {
    if (post.imageUrl && !mirroredPathFromItem(post.imageUrl)) {
      return false;
    }
  }
  for (const photo of photos) {
    if (!mirroredPathFromItem(photo.imageUrl)) {
      return false;
    }
  }
  return true;
}
