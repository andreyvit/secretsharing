'use strict';


const { test, expect } = require('./fixtures');
const { sendSecret, reveal, file } = require('./helpers');

// pagehide dispatches the event a browser fires when a page is put in the
// back-forward cache or unloaded. Browsers started by Playwright cannot be
// made to use the cache deterministically (Chromium turns it off, and pages
// sent no-store are not eligible anyway), so the handler is driven directly.
function pagehide(page) {
  return page.evaluate(() => window.dispatchEvent(new window.PageTransitionEvent('pagehide', { persisted: true })));
}


test('a revealed secret is gone from the page after pagehide, so a restored page shows none', async ({ page, newPerson }) => {
  const attachment = file('keep.txt', 'attached');
  const sent = await sendSecret(page, { text: 'bfcache canary text', files: [attachment] });

  const recipient = await newPerson();
  await recipient.goto(sent.link);
  await recipient.locator('#open-secret').click();
  expect(await reveal(recipient)).toBe('bfcache canary text');
  await expect(recipient.locator('#file-output-list li')).toHaveCount(1);

  await pagehide(recipient);
  await expect(recipient.locator('#view-gone')).toBeVisible();
  await expect(recipient.locator('#view-revealed')).toBeHidden();
  expect(await recipient.locator('body').textContent()).not.toContain('bfcache canary text');
  await expect(recipient.locator('#secret-output')).toHaveText('');
  await expect(recipient.locator('#file-output-list li')).toHaveCount(0);
  // Nothing left to copy or download either.
  await expect(recipient.locator('#copy-secret')).toBeHidden();
  await expect(recipient.locator('#download-all')).toBeHidden();
});

test('going back to a left secret page never shows the text', async ({ page, newPerson }) => {
  const sent = await sendSecret(page, { text: 'back-button canary' });
  const recipient = await newPerson();
  await recipient.goto(sent.link);
  await recipient.locator('#open-secret').click();
  await reveal(recipient);

  // Whether the browser restores the page from its cache (pagehide ran) or
  // loads it again (the fragment is gone, so Open is the incomplete-link
  // page), the text is not there.
  await recipient.goto('/about');
  await recipient.goBack();
  await expect(recipient.locator('#open-secret, #view-gone').first()).toBeVisible();
  expect(await recipient.locator('body').textContent()).not.toContain('back-button canary');
});
