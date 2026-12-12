'use strict';

// Send a secret, then open it as someone else.

const { test, expect } = require('./fixtures');
const { sendSecret, reveal, downloadFile, file } = require('./helpers');

test('a message and a file round-trip, and the link works once', async ({ page, newPerson }) => {
  const note = file('note.txt', 'attached ✓ ' + Date.now());
  const sent = await sendSecret(page, { text: 'hunter2 — ünïcödé', files: [note] });
  expect(sent.link).toMatch(/\/secret\/[0-9a-f]{32}#v1:/);

  const recipient = await newPerson();
  await recipient.goto(sent.link);
  await recipient.locator('#open-secret').click();
  await expect(recipient.locator('#view-revealed')).toBeVisible();
  expect(await reveal(recipient)).toBe('hunter2 — ünïcödé');
  expect((await downloadFile(recipient, 'note.txt')).equals(note.buffer)).toBe(true);

  const late = await newPerson();
  await late.goto(sent.link);
  await late.locator('#open-secret').click();
  await expect(late.locator('#view-gone')).toBeVisible();
});

test('the QR code is opt-in on the result page', async ({ page }) => {
  await sendSecret(page, { text: 'qr' });
  const qr = page.locator('#share-qr');
  await expect(qr).toBeHidden();
  await page.locator('#qr-toggle').click();
  await expect(qr).toBeVisible();
  await expect(page.locator('#share-qr-code svg, #share-qr-code canvas')).toHaveCount(1);
  await expect(page.locator('#qr-toggle')).toHaveAttribute('aria-expanded', 'true');
});

test('one fixed lifetime and no secondary password', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[name=ttl], input[type=password]')).toHaveCount(0);
  await expect(page.locator('[data-i18n="compose.submitHint"]')).toContainText('7 days');
  await expect(page.locator('#secret-files')).toHaveCount(1);
});

test('the compact layout fits mobile and remembers the theme', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 810 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await expect(page.locator('.site .brand, .rail, #manage-disclosure, nav')).toHaveCount(0);
  await page.locator('#theme-toggle').click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});
