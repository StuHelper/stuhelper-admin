import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { verifySnapshot } from './sync-contracts.mjs';

const source = verifySnapshot('platform');
const contract = fs.readFileSync('contracts/platform.openapi.yaml');
const version = (
  contract.toString('utf8').match(/\n {2}version: ['"]?([^'"\n]+)/) ?? []
)[1];
assert.equal(version, source.version);

const temporary = fs.mkdtempSync(
  path.join(os.tmpdir(), 'stuhelper-admin-platform-contract-'),
);
try {
  const output = path.join(temporary, 'platform.gen.ts');
  execFileSync(
    'pnpm',
    [
      '--dir',
      'scripts/openapi',
      'exec',
      'openapi-typescript',
      '../../contracts/platform.openapi.yaml',
      '-o',
      output,
    ],
    { stdio: 'inherit' },
  );
  assert.equal(
    fs.readFileSync(output, 'utf8'),
    fs.readFileSync('apps/web-antd/src/api/platform.gen.ts', 'utf8'),
  );
} finally {
  fs.rmSync(temporary, { recursive: true, force: true });
}
console.log(`PASS: platform contract ${source.revision}`);
