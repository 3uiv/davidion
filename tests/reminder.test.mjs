import test from 'node:test';
import assert from 'node:assert/strict';
import { SITE } from '../src/config.mjs';
import { homePage } from '../src/html.mjs';

test('the reminder popup is on the home page and lists every address Davidion is published at', () => {
  assert.ok(SITE.mirrors.length >= 7 && SITE.mirrors.every(u => /^https:\/\/[^\s]+\/$/.test(u)), 'mirrors are full https addresses');
  for (const lang of ['en', 'zh']) {
    const html = homePage(lang);
    const dialog = html.match(/<dialog id="reminder-dialog"[\s\S]*?<\/dialog>/)?.[0];
    assert.ok(dialog, 'dialog exists in ' + lang);
    for (const u of SITE.mirrors) assert.ok(dialog.includes(`href="${u}"`), `${u} is linked in ${lang}`);
    assert.ok(dialog.includes('data-close'), 'it can be closed');
  }
  const en = homePage('en');
  assert.ok(en.includes('Don’t lose access to Davidion!') && en.includes('Davidion is available at:'));
});

test('FIND DAVIDION button sits beside LOGBOOK and the NHS button uses a star', () => {
  for (const lang of ['en', 'zh']) {
    const html = homePage(lang);
    assert.ok(/id="logbook-btn"[^]*?<\/button><button id="find-btn">/.test(html), 'find button follows logbook in ' + lang);
    assert.ok(html.includes('★ NHS EDITION') && !html.includes('✚'), 'star, no plus in ' + lang);
  }
});
