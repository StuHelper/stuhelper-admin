import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

const root = fileURLToPath(new URL('../../', import.meta.url));
// Vite imports JSON directly. Convert YAML at generation time so the browser
// receives the provider's field rules without shipping a YAML parser.
for (const name of ['platform', 'verification']) {
  const document = parse(fs.readFileSync(path.join(root, 'contracts', name + '.openapi.yaml'), 'utf8'));
  assert.ok(document.components.schemas);
  const output = JSON.stringify(document.components.schemas, null, 2) + '\n';
  const file = path.join(root, 'apps/web-antd/src/api', name + '.schemas.json');
  if (process.argv.includes('--check')) {
    assert.equal(fs.readFileSync(file, 'utf8'), output, name + ' runtime schemas differ from OpenAPI');
  } else {
    fs.writeFileSync(file, output);
  }
}
