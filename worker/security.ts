const FB_CDN_SUFFIXES = ['.fbcdn.net', '.fbsbx.com'] as const;

const ALLOWED_FB_HOSTS = new Set([
  'facebook.com',
  'www.facebook.com',
  'm.facebook.com',
  'fb.com',
]);

export function isValidPageId(pageId: string): boolean {
  return /^[a-zA-Z0-9._-]{1,64}$/.test(pageId);
}

export function isAllowedFbCdnUrl(raw: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') {
    return false;
  }
  if (parsed.username || parsed.password) {
    return false;
  }
  if (parsed.port && parsed.port !== '443') {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  if (
    /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
    host === 'localhost' ||
    host.endsWith('.localhost')
  ) {
    return false;
  }
  return FB_CDN_SUFFIXES.some((suffix) => host === suffix.slice(1) || host.endsWith(suffix));
}

export function sanitizeFacebookLink(raw: string | undefined | null): string | undefined {
  if (!raw) {
    return undefined;
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== 'https:') {
    return undefined;
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_FB_HOSTS.has(host)) {
    return undefined;
  }
  return parsed.href;
}

export function validateMediaKey(key: string): boolean {
  return /^[a-zA-Z0-9._-]{1,128}$/.test(key);
}

export function safeContentType(contentType: string | null): string | undefined {
  if (!contentType) {
    return undefined;
  }
  const base = contentType.split(';')[0].trim().toLowerCase();
  if (
    base === 'image/jpeg' ||
    base === 'image/png' ||
    base === 'image/webp' ||
    base === 'image/gif'
  ) {
    return base;
  }
  return undefined;
}