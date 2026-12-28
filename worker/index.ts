import { handleRequest } from './handlers';
import { syncFacebookContent } from './sync';
import type { Env } from './env';

export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    return handleRequest(request, env);
  },

  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(syncFacebookContent(env));
  },
};

export { handleFacebookApi, handleRequest } from './handlers';
export { isFacebookConfigured, syncFacebookContent, readPostsSnapshot, readPhotosSnapshot } from './sync';
export {
  isAllowedFbCdnUrl,
  sanitizeFacebookLink,
  validateMediaKey,
} from './security';
export { fetchAllowedImage, mirrorImageToR2, hashUrl } from './mirror';
export { normalizePost, MetaApiError } from './facebook-api';