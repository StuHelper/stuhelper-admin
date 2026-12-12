import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(import.meta.dirname, '../../');

function parseNginxBytes(raw: string) {
  const match = /^(\d+)([kmg]?)$/i.exec(raw.trim());
  if (!match) return Number.NaN;
  const amount = Number(match[1]);
  const unit = (match[2] ?? '').toLowerCase();
  if (unit === 'k') return amount * 1024;
  if (unit === 'm') return amount * 1024 * 1024;
  if (unit === 'g') return amount * 1024 * 1024 * 1024;
  return amount;
}

describe('container and nginx runtime configuration', () => {
  it('aligns nginx body size, proxy timeouts, cache control and security headers with client limits', () => {
    const conf = fs.readFileSync(path.join(repoRoot, 'deploy/nginx.conf'), 'utf8');

    const bodySizeMatch = /client_max_body_size\s+([^;\s]+)\s*;/.exec(conf);
    expect(bodySizeMatch).not.toBeNull();
    expect(parseNginxBytes(bodySizeMatch?.[1] ?? '')).toBeGreaterThanOrEqual(
      16 * 1024 * 1024,
    );

    const readTimeout = /proxy_read_timeout\s+(\d+)s\s*;/.exec(conf);
    const sendTimeout = /proxy_send_timeout\s+(\d+)s\s*;/.exec(conf);
    expect(Number(readTimeout?.[1] ?? 0)).toBeGreaterThan(120);
    expect(Number(sendTimeout?.[1] ?? 0)).toBeGreaterThan(120);
    expect(conf).toMatch(/proxy_set_header\s+X-Forwarded-Proto\s+\$scheme\s*;/);

    for (const entry of ['/index.html', '/_app.config.js']) {
      const escaped = entry.replaceAll('.', String.raw`\.`);
      const block = new RegExp(
        String.raw`location\s*=\s*${escaped}\s*\{([^}]*)\}`,
      ).exec(conf)?.[1];
      expect(block, `missing location = ${entry}`).toBeTruthy();
      expect(block).toMatch(/Cache-Control\s+"no-cache"/);
      expect(block).toMatch(/X-Content-Type-Options\s+"nosniff"/);
      expect(block).toMatch(/frame-ancestors\s+'none'/);
      expect(block).toContain("connect-src 'self' https://media.stuhelper.com\"");
      expect(block).toMatch(/Referrer-Policy/);
    }

    const spaBlock = /location\s+\/\s*\{([^}]*)\}/.exec(conf)?.[1] ?? '';
    expect(spaBlock).toMatch(/X-Content-Type-Options\s+"nosniff"/);
    expect(spaBlock).toMatch(/frame-ancestors\s+'none'/);
    expect(spaBlock).toContain("connect-src 'self' https://media.stuhelper.com\"");
    expect(spaBlock).toMatch(/Referrer-Policy/);
  });

  it('passes APP_VERSION into the Vite build stage, copies root dist and runs nginx unprivileged', () => {
    const dockerfile = fs.readFileSync(path.join(repoRoot, 'Dockerfile'), 'utf8');
    const stages = dockerfile.split(/^FROM\s+/m).slice(1);
    expect(stages.length).toBeGreaterThanOrEqual(2);

    for (const stage of stages) {
      const imageRef = stage.split(/\s+/)[0] ?? '';
      expect(imageRef).not.toContain('@sha256:');
      expect(imageRef).toContain(':');
    }

    const buildStage = stages[0] ?? '';
    const runtimeStage = stages[1] ?? '';
    expect(buildStage).toContain('ARG VITE_BASE=/');
    expect(buildStage).toContain('ENV VITE_BASE=${VITE_BASE}');
    const nginx = fs.readFileSync(path.join(repoRoot, 'deploy/nginx.conf'), 'utf8');
    expect(nginx).toContain('location /admin/');
    expect(nginx).toContain('rewrite ^/admin/(.*)$ /$1 last;');
    expect(buildStage).toMatch(/^\s*ARG\s+APP_VERSION\b/m);
    expect(buildStage).toMatch(/^\s*ENV\s+VITE_APP_VERSION=\$\{APP_VERSION\}/m);
    expect(runtimeStage).toContain('COPY --from=build /src/dist /usr/share/nginx/html');
    expect(runtimeStage).toMatch(/^\s*USER\s+nginx\s*$/m);

    const viteConfig = fs.readFileSync(path.join(repoRoot, 'vite.config.ts'), 'utf8');
    expect(viteConfig).toContain('VITE_APP_VERSION');
    expect(viteConfig).toContain('VITE_BASE');
  });
});
