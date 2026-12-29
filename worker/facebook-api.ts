import { GRAPH_API_VERSION } from './env';
import { sanitizeFacebookLink } from './security';
import type { NormalizedPhoto, NormalizedPost } from './types';

const POST_FIELDS =
  'message,created_time,permalink_url,full_picture,attachments{media,media_type,subattachments}';
const PHOTO_FIELDS = 'images,name,created_time,link';

interface GraphPaging {
  next?: string;
}

interface GraphListResponse<T> {
  data?: T[];
  paging?: GraphPaging;
}

interface RawPost {
  id: string;
  message?: string;
  created_time?: string;
  permalink_url?: string;
  full_picture?: string;
  attachments?: {
    data?: Array<{
      media_type?: string;
      media?: { image?: { src?: string } };
      subattachments?: { data?: Array<{ media?: { image?: { src?: string } } }> };
    }>;
  };
}

interface RawPhoto {
  id: string;
  name?: string;
  created_time?: string;
  link?: string;
  images?: Array<{ source?: string; width?: number; height?: number }>;
}

export class MetaApiError extends Error {
  constructor(readonly status: number) {
    super(`Meta API error (${status})`);
    this.name = 'MetaApiError';
  }
}

const GRAPH_FETCH_INIT: RequestInit = {
  redirect: 'manual',
};

function assertGraphResponse(response: Response): void {
  if (response.status >= 300 && response.status < 400) {
    throw new MetaApiError(response.status);
  }
  if (!response.ok) {
    throw new MetaApiError(response.status);
  }
}

async function graphGet<T>(
  path: string,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const url = `https://graph.facebook.com/${GRAPH_API_VERSION}${path}`;
  const response = await fetchImpl(url, {
    ...GRAPH_FETCH_INIT,
    headers: { Authorization: `Bearer ${token}` },
  });
  assertGraphResponse(response);
  return (await response.json()) as T;
}

async function graphGetUrl<T>(url: string, token: string, fetchImpl: typeof fetch): Promise<T> {
  const response = await fetchImpl(url, {
    ...GRAPH_FETCH_INIT,
    headers: { Authorization: `Bearer ${token}` },
  });
  assertGraphResponse(response);
  return (await response.json()) as T;
}

async function graphGetAllPages<T>(
  initialPath: string,
  token: string,
  fetchImpl: typeof fetch,
  maxPages = 5,
): Promise<T[]> {
  const items: T[] = [];
  let nextUrl: string | undefined = `https://graph.facebook.com/${GRAPH_API_VERSION}${initialPath}`;
  let pages = 0;
  while (nextUrl && pages < maxPages) {
    const page: GraphListResponse<T> = await graphGetUrl<GraphListResponse<T>>(
      nextUrl,
      token,
      fetchImpl,
    );
    if (page.data?.length) {
      items.push(...page.data);
    }
    nextUrl = page.paging?.next;
    pages += 1;
  }
  return items;
}

function pickPostImage(raw: RawPost): string | undefined {
  if (raw.full_picture) {
    return raw.full_picture;
  }
  const attachments = raw.attachments?.data ?? [];
  for (const att of attachments) {
    const src = att.media?.image?.src;
    if (src) {
      return src;
    }
    for (const sub of att.subattachments?.data ?? []) {
      const subSrc = sub.media?.image?.src;
      if (subSrc) {
        return subSrc;
      }
    }
  }
  return undefined;
}

function pickBestPhotoImage(raw: RawPhoto): string | undefined {
  const images = raw.images ?? [];
  if (!images.length) {
    return undefined;
  }
  const sorted = [...images].sort(
    (a, b) => (b.width ?? 0) * (b.height ?? 0) - (a.width ?? 0) * (a.height ?? 0),
  );
  return sorted[0]?.source;
}

export function normalizePost(raw: RawPost): NormalizedPost | null {
  if (!raw.id || !raw.created_time) {
    return null;
  }
  const permalinkUrl = sanitizeFacebookLink(raw.permalink_url);
  return {
    id: raw.id,
    message: raw.message?.trim() || undefined,
    createdTime: raw.created_time,
    permalinkUrl,
    imageUrl: pickPostImage(raw),
  };
}

export function normalizePhoto(raw: RawPhoto): NormalizedPhoto | null {
  if (!raw.id || !raw.created_time) {
    return null;
  }
  const imageUrl = pickBestPhotoImage(raw);
  if (!imageUrl) {
    return null;
  }
  const link = sanitizeFacebookLink(raw.link);
  return {
    id: raw.id,
    name: raw.name?.trim() || undefined,
    createdTime: raw.created_time,
    link,
    imageUrl,
  };
}

export const GRAPH_POST_PAGE_LIMIT = 25;
export const GRAPH_PHOTO_PAGE_LIMIT = 50;
export const GRAPH_MAX_PAGES = 5;

export async function fetchNormalizedPosts(
  pageId: string,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<NormalizedPost[]> {
  const path = `/${pageId}/posts?fields=${encodeURIComponent(POST_FIELDS)}&limit=${GRAPH_POST_PAGE_LIMIT}`;
  const raw = await graphGetAllPages<RawPost>(path, token, fetchImpl, GRAPH_MAX_PAGES);
  return raw.map(normalizePost).filter((p): p is NormalizedPost => p !== null);
}

export async function fetchNormalizedPhotos(
  pageId: string,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<NormalizedPhoto[]> {
  const path = `/${pageId}/photos?fields=${encodeURIComponent(PHOTO_FIELDS)}&limit=${GRAPH_PHOTO_PAGE_LIMIT}&type=uploaded`;
  const raw = await graphGetAllPages<RawPhoto>(path, token, fetchImpl, GRAPH_MAX_PAGES);
  return raw.map(normalizePhoto).filter((p): p is NormalizedPhoto => p !== null);
}
