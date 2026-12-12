'use strict';


const { test, expect } = require('./fixtures');
const { sendSecret, reveal } = require('./helpers');

const NO_HASH = /^[^#]*$/;

test('the secret page drops the key from the URL and Open still works', async ({ page, newPerson }) => {
  const sent = await sendSecret(page, { text: 'fragment hygiene' });
  expect(sent.link).toMatch(/#v1:/);

  const recipient = await newPerson();
  await recipient.goto(sent.link);
  await expect(recipient).toHaveURL(NO_HASH);
  expect(new URL(recipient.url()).pathname).toBe(new URL(sent.link).pathname);
  expect(await recipient.evaluate(() => window.location.hash)).toBe('');

  await recipient.locator('#open-secret').click();
  await expect(recipient.locator('#view-revealed')).toBeVisible();
  expect(await reveal(recipient)).toBe('fragment hygiene');
});

test('reloading the cleaned secret URL says the link is incomplete, without claiming', async ({ page, newPerson }) => {
  const sent = await sendSecret(page, { text: 'still there' });
  const recipient = await newPerson();
  let claims = 0;
  recipient.on('request', (req) => { if (req.method() === 'GET' && req.url().includes('/api/secret/')) claims++; });
  await recipient.goto(sent.link);
  await expect(recipient).toHaveURL(NO_HASH);

  await recipient.reload();
  await recipient.locator('#open-secret').click();
  await expect(recipient.locator('#consume-error')).toBeVisible();
  await expect(recipient.locator('#consume-error-text')).toContainText('everything after the #');
  expect(claims).toBe(0);

  // The secret was never touched. Pasting the full link into the same tab
  // changes only the fragment (a same-document navigation), and the page
  // recovers from the incomplete-link state.
  await recipient.goto(sent.link);
  await expect(recipient).toHaveURL(NO_HASH);
  await expect(recipient.locator('#consume-error')).toBeHidden();
  await recipient.locator('#open-secret').click();
  await expect(recipient.locator('#view-revealed')).toBeVisible();
  expect(await reveal(recipient)).toBe('still there');
  expect(claims).toBe(1);
});
