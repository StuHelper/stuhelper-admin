import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const localesDir = fileURLToPath(new URL('../src/locales', import.meta.url));
const cache = new Map();

export function readLocale(locale) {
  let loaded = cache.get(locale);
  if (!loaded) {
    loaded = JSON.parse(fs.readFileSync(path.join(localesDir, `${locale}.json`), 'utf8'));
    cache.set(locale, loaded);
  }
  return loaded;
}

export function readLocaleNamespace(locale, namespace) {
  return readLocale(locale)[namespace];
}
