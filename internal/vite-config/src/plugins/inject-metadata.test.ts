import { afterEach, expect, it, vi } from 'vitest';

import { viteMetadataPlugin } from './inject-metadata';

afterEach(() => vi.unstubAllEnvs());

it('uses the UTC source timestamp in metadata for reproducible builds', async () => {
  vi.stubEnv('SOURCE_DATE_EPOCH', '1704067200');
  const plugin = await viteMetadataPlugin();
  if (!plugin || typeof plugin !== 'object' || !('config' in plugin) || typeof plugin.config !== 'function') {
    throw new Error('missing metadata plugin configuration');
  }
  const config = await Reflect.apply(plugin.config, undefined, []);
  const metadata = JSON.parse(config.define.__VBEN_ADMIN_METADATA__);
  expect(metadata.buildTime).toBe('2024-01-01T00:00:00.000Z');
});
