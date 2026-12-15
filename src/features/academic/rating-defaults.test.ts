import { expect, it } from 'vitest';

import policy from '../../../locale-policy.json';
import metadata from '../../locale-metadata.json';
import { dimensions } from './api';
import defaults from './rating-defaults.json';

it('keeps runtime locale metadata minimal and all rating defaults in dictionary order', async () => {
  expect(metadata).toEqual({
    default: policy.default, default_time_zone: policy.default_time_zone, languages: policy.languages,
  });
  expect(Object.keys(defaults)).toEqual(Object.keys(metadata.languages));
  for (const [locale, rows] of Object.entries(defaults)) {
    const { default: messages } = await import(`../../locales/${locale}.json`);
    expect(rows).toEqual(dimensions.map((name) => {
      const rating = messages.page.moderation.ratings[name];
      return [rating.label, rating.level1, rating.level2, rating.level3, rating.level4, rating.level5];
    }));
  }
});
