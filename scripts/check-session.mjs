import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { verifySnapshot } from './sync-contracts.mjs';

const generated = fs.existsSync('apps/web-antd') ? 'apps/web-antd/src/api/session.gen.ts' : 'src/api/session.gen.ts';
const source = verifySnapshot('session');
const contract = fs.readFileSync('contracts/session.openapi.json');
assert.equal(source.version, JSON.parse(contract).info.version);
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'stuhelper-session-contract-'));
try {
  const target = path.join(temporary, 'session.gen.ts');
  execFileSync('pnpm', ['exec', 'openapi-typescript', path.resolve('contracts/session.openapi.json'), '-o', target], { cwd: 'scripts/openapi', stdio: 'inherit' });
  assert.equal(fs.readFileSync(generated, 'utf8'), fs.readFileSync(target, 'utf8'));
} finally { fs.rmSync(temporary, { recursive: true, force: true }); }
console.log('PASS: session contract provenance and generated types');
