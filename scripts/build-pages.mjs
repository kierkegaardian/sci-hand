import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

// This directory contains only reproducible build output, never user uploads.
rmSync('dist/pages', { recursive: true, force: true });
mkdirSync('dist/pages', { recursive: true });
cpSync('public', 'dist/pages', { recursive: true });
execFileSync('npx', ['wrangler', 'deploy', '--config', 'wrangler.worker.jsonc',
  '--dry-run', '--outdir', 'dist/bundle'], { stdio: 'inherit' });
// Keep server source maps and Wrangler metadata out of the public assets.
const worker = readFileSync('dist/bundle/index.js', 'utf8')
  .replace(/^\/\/# sourceMappingURL=.*$/gm, '');
writeFileSync('dist/pages/_worker.js', worker);
execFileSync(process.execPath, ['--check', 'dist/pages/_worker.js'], { stdio: 'inherit' });
writeFileSync('dist/pages/_routes.json', JSON.stringify({
  version: 1, include: ['/*'], exclude: [],
}) + '\n');
