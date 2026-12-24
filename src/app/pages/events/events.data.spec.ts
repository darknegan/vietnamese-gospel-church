import { describe, expect, it } from 'vitest';
import {
  EVENT_CATEGORY_LABELS,
  EventCategory,
  eventCategoryLabel,
} from './events.data';

const CATEGORIES: EventCategory[] = ['Worship', 'Prayer', 'Family', 'Community', 'Youth'];

describe('eventCategoryLabel', () => {
  it('maps every EventCategory to English and Vietnamese labels', () => {
    expect(eventCategoryLabel('Worship', 'en')).toBe('Worship');
    expect(eventCategoryLabel('Worship', 'vi')).toBe('Thờ phượng');
    expect(eventCategoryLabel('Prayer', 'vi')).toBe('Cầu nguyện');
    expect(eventCategoryLabel('Family', 'vi')).toBe('Gia đình');
    expect(eventCategoryLabel('Community', 'vi')).toBe('Cộng đồng');
    expect(eventCategoryLabel('Youth', 'vi')).toBe('Thanh niên');
  });

  it('covers all category ids in EVENT_CATEGORY_LABELS', () => {
    for (const id of CATEGORIES) {
      expect(EVENT_CATEGORY_LABELS[id].en).toBeTruthy();
      expect(EVENT_CATEGORY_LABELS[id].vi).toBeTruthy();
      expect(eventCategoryLabel(id, 'en')).toBe(EVENT_CATEGORY_LABELS[id].en);
      expect(eventCategoryLabel(id, 'vi')).toBe(EVENT_CATEGORY_LABELS[id].vi);
    }
  });
});