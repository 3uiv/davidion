import test from 'node:test';
import assert from 'node:assert/strict';
import { homePage, infoPage } from '../src/html.mjs';

test('Socials sits next to Guide with the same button style, and opens a Guide-style window', () => {
  for (const lang of ['en', 'zh']) {
    const html = homePage(lang);
    assert.match(html, /<span class="intro-right"><button class="text-button" id="socials-link">[^<]+<\/button><button class="text-button" id="guide-link">[^<]+<\/button><\/span>/);
    assert.ok(html.includes('<details id="socials" class="guide-panel socials-panel">'));
    assert.ok(html.includes('id="close-socials"') && html.includes('class="guide-sheet"'));
  }
});
test('Socials lists the exact links and the business address', () => {
  const html = homePage('en');
  assert.ok(html.includes('<a href="https://www.tiktok.com/@xts3y" target="_blank" rel="noopener noreferrer">Tiktok: @xts3y</a>'));
  assert.ok(html.includes('<a href="https://www.instagram.com/xts6y/" target="_blank" rel="noopener noreferrer">Instagram: @xts6y</a>'));
  assert.ok(html.includes('<a class="mail" href="mailto:8uiv@proton.me">Business &amp; Legal Inquiries: 8uiv@proton.me</a>'));
});
test('the privacy page no longer has the External AI links section, and the rest of it is intact', () => {
  const privacy = infoPage('/privacy');
  assert.ok(!privacy.includes('External AI links') && !privacy.includes('AI icons open third-party services'));
  assert.ok(privacy.includes('Privacy at Davidion') && privacy.includes('We do not sell player records'));
});
