// Builds a static copy of the site in dist/ that any static host can serve.
// The game still talks to your Cloudflare Worker for timing, scoring and storage.
//   API_BASE=https://davidion.YOURNAME.workers.dev npm run build:static
import { mkdir, writeFile, cp, rm } from 'node:fs/promises';
import { homePage, infoPage } from '../src/html.mjs';
import { documents } from '../src/docs.mjs';

const arg = process.argv.find(a => a.startsWith('--api='))?.slice(6);
const api = (process.env.API_BASE || arg || '').replace(/\/$/, '');
if (!/^https?:\/\/[^/\s]+$/.test(api)) {
  console.error('Set API_BASE to your Worker address (no path), e.g.\n  API_BASE=https://davidion.YOURNAME.workers.dev npm run build:static');
  process.exit(1);
}
const env = { API_BASE: api };
// The Worker picks the language from ?lang=; static hosts can't, so Chinese lives at /zh/.
const fix = html => html.replaceAll('href="/?lang=zh"', 'href="/zh/"').replaceAll('href="/?lang=en"', 'href="/"');

await rm('dist', { recursive: true, force: true });
await mkdir('dist/zh', { recursive: true });
await cp('public', 'dist', { recursive: true });
await writeFile('dist/index.html', fix(homePage('en', env)));
await writeFile('dist/zh/index.html', fix(homePage('zh', env)));
for (const page of ['privacy', 'about']) {
  await mkdir('dist/' + page, { recursive: true });
  await writeFile(`dist/${page}/index.html`, fix(infoPage('/' + page)));
}
for (const [path, body] of Object.entries(documents())) await writeFile('dist' + path, body);
console.log(`Static site written to dist/ (API: ${api}). Deploy that folder to any static host.`);
