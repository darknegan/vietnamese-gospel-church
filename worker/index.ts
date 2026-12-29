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
export {
  fetchAllowedImage,
  hashUrl,
  mediaKeyForEntity,
  mirrorImageForEntity,
  mirrorImageToR2,
} from './mirror';
export {
  ExternalRequestBudget,
  SYNC_EXTERNAL_SUBREQUEST_BUDGET,
  WORKERS_FREE_EXTERNAL_SUBREQUEST_LIMIT,
} from './budget';
export { normalizePost, MetaApiError } from './facebook-api';