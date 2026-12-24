import { describe, expect, it } from 'vitest';
import { CATEGORY_FILTERS, FEATURED_EVENT } from './events.data';

describe('events.data', () => {
  it('does not include an empty Prayer category filter', () => {
    const ids = CATEGORY_FILTERS.map((f) => f.id);
    expect(ids).not.toContain('Prayer');
  });

  it('featured Sunday worship uses dynamic next-Sunday date parts', () => {
    expect(FEATURED_EVENT).not.toBeNull();
    expect(FEATURED_EVENT!.date).toMatch(/^\d{1,2}$/);
    expect(FEATURED_EVENT!.month.en).toMatch(/^[A-Z][a-z]{2}$/);
    expect(FEATURED_EVENT!.month.vi).toMatch(/^Th\d{1,2}$/);
  });
});