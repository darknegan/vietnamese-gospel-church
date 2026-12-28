import type { Env } from './env';
import { isFacebookConfigured, readPhotosSnapshot, readPostsSnapshot } from './sync';
import { safeContentType, validateMediaKey } from './security';
import type { FacebookListResponse } from './types';

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=120',
} as const;

function methodNotAllowed(): Response {
  return new Response(null, { status: 405 });
}

function json<T>(body: T, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function unconfiguredListResponse(): Response {
  const body: FacebookListResponse<never> = { configured: false, items: [] };
  return json(body);
}

export async function handleFacebookApi(request: Request, env: Env): Promise<Response | null> {
  const url = new URL(request.url);
  const { pathname } = url;

  if (!pathname.startsWith('/api/facebook')) {
    return null;
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return methodNotAllowed();
  }

  const mediaMatch = pathname.match(/^\/api\/facebook\/media\/([^/]+)$/);
  if (mediaMatch) {
    return handleMediaRequest(request, env, decodeURIComponent(mediaMatch[1]));
  }

  if (pathname === '/api/facebook/posts') {
    return handleListRequest(request, env, 'posts');
  }

  if (pathname === '/api/facebook/photos') {
    return handleListRequest(request, env, 'photos');
  }

  return new Response(null, { status: 404 });
}

async function handleListRequest(
  request: Request,
  env: Env,
  kind: 'posts' | 'photos',
): Promise<Response> {
  if (!isFacebookConfigured(env)) {
    return unconfiguredListResponse();
  }

  const snapshot =
    kind === 'posts' ? await readPostsSnapshot(env) : await readPhotosSnapshot(env);

  const body: FacebookListResponse<unknown> = {
    configured: true,
    items: snapshot?.items ?? [],
    fetchedAt: snapshot?.fetchedAt,
  };

  if (request.method === 'HEAD') {
    return new Response(null, { status: 200, headers: JSON_HEADERS });
  }
  return json(body);
}

async function handleMediaRequest(
  request: Request,
  env: Env,
  key: string,
): Promise<Response> {
  if (!isFacebookConfigured(env) || !env.FB_MEDIA) {
    return new Response(null, { status: 404 });
  }
  if (!validateMediaKey(key)) {
    return new Response(null, { status: 400 });
  }

  const object = await env.FB_MEDIA.get(key);
  if (!object) {
    return new Response(null, { status: 404 });
  }

  const contentType =
    safeContentType(object.httpMetadata?.contentType ?? null) ?? 'application/octet-stream';
  if (!contentType.startsWith('image/')) {
    return new Response(null, { status: 404 });
  }

  const headers = new Headers();
  headers.set('Content-Type', contentType);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Cache-Control', 'public, max-age=86400, immutable');

  if (request.method === 'HEAD') {
    return new Response(null, { status: 200, headers });
  }

  return new Response(object.body, { status: 200, headers });
}

export async function handleRequest(request: Request, env: Env): Promise<Response> {
  const apiResponse = await handleFacebookApi(request, env);
  if (apiResponse) {
    return apiResponse;
  }
  return env.ASSETS.fetch(request);
}