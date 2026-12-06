
// Builds a static copy of the site for static hosting.
// Example:
// API_BASE=https://your-worker.workers.dev BASE_PATH=/davidion/ npm run build:static

import {
  mkdir,
  writeFile,
  cp,
  rm,
  readdir,
  readFile
} from 'node:fs/promises';

import { homePage, infoPage } from '../src/html.mjs';
import { documents } from '../src/docs.mjs';

const arg = process.argv.find(a => a.startsWith('--api='))?.slice(6);
const api = (process.env.API_BASE || arg || '').replace(/\/$/, '');

if (!/^https?:\/\/[^/\s]+$/.test(api)) {
  console.error(
    'Set API_BASE to your Worker address, e.g.\n' +
    'API_BASE=https://your-worker.workers.dev'
  );
  process.exit(1);
}

const rawBase = (process.env.BASE_PATH || '').trim();
const basePath = rawBase
  ? '/' + rawBase.split('/').filter(Boolean).join('/') + '/'
  : '';

const env = { API_BASE: api };

const fixLanguage = html =>
  html
    .replaceAll('href="/?lang=zh"', 'href="/zh/"')
    .replaceAll('href="/?lang=en"', 'href="/"');

await rm('dist', { recursive: true, force: true });
await mkdir('dist/zh', { recursive: true });

await cp('public', 'dist', { recursive: true });

await writeFile(
  'dist/index.html',
  fixLanguage(homePage('en', env))
);

await writeFile(
  'dist/zh/index.html',
  fixLanguage(homePage('zh', env))
);

for (const page of ['privacy', 'about']) {
  await mkdir('dist/' + page, { recursive: true });

  await writeFile(
    `dist/${page}/index.html`,
    fixLanguage(infoPage('/' + page))
  );
}

for (const [path, body] of Object.entries(documents())) {
  await writeFile('dist' + path, body);
}

// Prefix root-relative paths for GitHub project Pages.
async function rewriteDirectory(directory) {
  for (const entry of await readdir(directory, {
    withFileTypes: true
  })) {
    const path = `${directory}/${entry.name}`;

    if (entry.isDirectory()) {
      await rewriteDirectory(path);
      continue;
    }

    if (!/\.(html|mjs|js|css|json|webmanifest)$/i.test(entry.name)) {
      continue;
    }

    let content = await readFile(path, 'utf8');

    if (basePath) {
      content = content.replace(
        /(["'])\/(?![/>]|api\/)/g,
        `$1${basePath}`
      );
    }

    await writeFile(path, content);
  }
}

await rewriteDirectory('dist');

console.log(
  `Static site written to dist/ (API: ${api}, base path: ${basePath || '/'})`
);
