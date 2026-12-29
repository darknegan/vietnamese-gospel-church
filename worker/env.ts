export interface Env {
  ASSETS: Fetcher;
  FB_PAGE_TOKEN?: string;
  FB_PAGE_ID?: string;
  FB_CACHE?: KVNamespace;
  FB_MEDIA?: R2Bucket;
}

export const KV_POSTS_KEY = 'facebook:posts';
export const KV_PHOTOS_KEY = 'facebook:photos';
export const KV_MIRROR_STATS_KEY = 'facebook:mirror-stats';

export const GRAPH_API_VERSION = 'v27.0';
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export const MEDIA_KEY_REGEX = /^[a-zA-Z0-9._-]{1,128}$/;