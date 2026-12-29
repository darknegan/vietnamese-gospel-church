/** Workers Free external subrequest limit (graph.facebook.com + CDN fetches). */
export const WORKERS_FREE_EXTERNAL_SUBREQUEST_LIMIT = 50;

/**
 * Stay below the platform limit to absorb unexpected extra fetches.
 * Internal R2/KV subrequests use a separate 1,000/invocation pool on Free.
 */
export const SYNC_EXTERNAL_SUBREQUEST_BUDGET = 45;

export const MAX_MIRROR_FAIL_ATTEMPTS = 3;

export type ExternalFetchFn = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export class ExternalRequestBudget {
  private used = 0;

  constructor(readonly limit: number = SYNC_EXTERNAL_SUBREQUEST_BUDGET) {}

  get usedCount(): number {
    return this.used;
  }

  get remaining(): number {
    return Math.max(0, this.limit - this.used);
  }

  tryConsume(count = 1): boolean {
    if (count <= 0) {
      return true;
    }
    if (this.used + count > this.limit) {
      return false;
    }
    this.used += count;
    return true;
  }
}

export function wrapExternalFetch(
  fetchImpl: ExternalFetchFn,
  budget: ExternalRequestBudget,
): ExternalFetchFn {
  return async (input, init) => {
    if (!budget.tryConsume(1)) {
      throw new BudgetExhaustedError();
    }
    return fetchImpl(input, init);
  };
}

export class BudgetExhaustedError extends Error {
  constructor() {
    super('External request budget exhausted');
    this.name = 'BudgetExhaustedError';
  }
}