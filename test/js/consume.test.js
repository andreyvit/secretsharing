'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { fakeResponse, installFetch } = require('./fakes');
const { ID, VALID_FRAG, BASE, boot, sealed, disabled, reset, load, waitFor } = require('./consumeHarness');

test('does nothing without dependencies or the consume page', (t) => {
  reset();
  load('consume');
  const calls = installFetch([]);
  const a = boot(t, BASE + ID + VALID_FRAG, { noPage: true });
  a.open();
  assert.equal(a.env.windowListeners.beforeunload, undefined);
  const b = boot(t, BASE + ID + VALID_FRAG, { modules: ['consumeView', 'consume'] });
  b.open();
  assert.equal(b.env.windowListeners.beforeunload, undefined);
  assert.equal(calls.length, 0);
});

test('production ignores ?preview=secret: nothing is rendered or fetched', (t) => {
  const calls = installFetch([]);
  const a = boot(t, BASE + ID + '?preview=secret&text=SPOOF' + VALID_FRAG);
  assert.equal(window.gonePreview, undefined);
  assert.equal(a.$('secret-output').textContent, '');
  assert.equal(a.$('view-revealed').hidden, true);
  assert.equal(a.$('view-open').hidden, false);
  const b = boot(t, BASE + 'x?preview=secret&text=SPOOF');
  assert.equal(b.$('secret-output').textContent, '');
  assert.equal(b.$('view-revealed').hidden, true);
  b.open();
  assert.match(b.$('consume-error-text').textContent, /missing its key/);
  assert.equal(calls.length, 0);
});

test('fragment and id problems show the Open page, then explain on Open without fetching', (t) => {
  const calls = installFetch([]);
  const BAD = /everything after the #/;
  const cases = [
    [BASE + ID, BAD],
    [BASE + ID + '#v1:short', BAD],
    [BASE + ID + '#v1:bad+chars/xx', BAD],
    [BASE + ID + '#v1:' + 'A'.repeat(42) + 'B', BAD],
    [BASE + ID + '#v01:' + 'A'.repeat(43), BAD],
    [BASE + ID + '#v3:' + 'A'.repeat(43), /newer version of Secret Sharing/],
    [BASE + 'not-an-id' + VALID_FRAG, /isn\u2019t valid/]
  ];
  for (const [url, want] of cases) {
    const { $, open } = boot(t, url);
    assert.equal($('view-open').hidden, false, url);
    assert.equal($('consume-error').hidden, true, url);
    assert.ok(!disabled($), url);
    open();
    assert.match($('consume-error-text').textContent, want, url);
    assert.equal($('consume-error').hidden, false);
    assert.ok(disabled($), url);
    open();
  }
  assert.equal(calls.length, 0);
});

test('nothing is fetched until Open; then fetch, decrypt, decode files and acknowledge', async (t) => {
  const plain = await (async () => {
    reset();
    load('fileMeta', 'envelope');
    return window.goneEnvelope.encode('top secret', [{ name: 'a.txt', type: 'text/plain', bytes: new Uint8Array([65]) }]);
  })();
  const s = await sealed(plain);
  const calls = installFetch([s.get, () => fakeResponse({ status: 204 })]);
  const { $, env, open } = boot(t, BASE + ID + s.frag);
  assert.equal(calls.length, 0);
  assert.equal(env.windowListeners.beforeunload, undefined);
  open();
  open();
  assert.equal($('open-secret').getAttribute('aria-busy'), 'true');
  assert.equal(typeof env.windowListeners.beforeunload, 'function');
  assert.equal(typeof env.windowListeners.pagehide, 'function');
  await waitFor(() => calls.length === 2);
  await waitFor(() => $('view-revealed').hidden === false);
  assert.equal($('revealed-heading').textContent, 'Here\u2019s your secret and a file.');
  assert.equal($('secret-output').textContent, 'top secret');
  assert.equal($('file-output-list').children.length, 1);
  assert.equal($('ack-warning').hidden, true);
  assert.equal(calls[0].url, `https://gone.test/api/secret/${ID}`);
  assert.equal(calls[1].init.method, 'DELETE');
  assert.deepEqual(calls[1].init.headers, { 'X-Gone-Claim': 'claim-1' });
  open();
  assert.equal(calls.length, 2);
  const ev = { preventDefault() { this.prevented = true; } };
  env.windowListeners.beforeunload(ev);
  assert.equal(ev.prevented, true);
  env.windowListeners.pagehide();
});

test('a failed acknowledgement shows the warning', async (t) => {
  const s = await sealed('just text');
  installFetch([s.get, ...Array(3).fill(() => fakeResponse({ status: 500 }))]);
  const { $, open } = boot(t, BASE + ID + s.frag);
  open();
  await waitFor(() => !$('ack-warning').hidden);
  assert.equal($('revealed-heading').textContent, 'Here\u2019s your secret.');
  assert.equal($('secret-output').textContent, 'just text');
});

test('a retryable failure leaves Open usable and the retry reuses the claim', async (t) => {
  const s = await sealed('again');
  const calls = installFetch([s.short, s.short, s.short, s.get, () => fakeResponse({ status: 204 })]);
  const { $, logs, open } = boot(t, BASE + ID + s.frag);
  open();
  await waitFor(() => !$('consume-error').hidden);
  assert.match($('consume-error-text').textContent, /interrupted/);
  assert.equal(disabled($), false);
  assert.equal($('open-secret').hasAttribute('aria-busy'), false);
  assert.ok(logs.error.length > 0);
  open();
  assert.equal($('consume-error').hidden, true);
  await waitFor(() => calls.length === 5);
  assert.deepEqual(calls[3].init.headers, { 'X-Gone-Claim': 'claim-1' });
  await waitFor(() => $('view-revealed').hidden === false);
});

test('final failures lock Open; gone shows the gone view', async (t) => {
  const s = await sealed('x');
  const locked = (re) => (d) => {
    assert.match(d.$('consume-error-text').textContent, re);
    assert.ok(disabled(d.$));
  };
  const gone = (d) => {
    assert.equal(d.$('view-gone').hidden, false);
    assert.equal(d.$('consume-error').hidden, true);
    assert.equal(d.logs.error.length, 0);
  };
  const cases = [
    ['wrong key', [s.get], '#v1:' + 'A'.repeat(43), locked(/Couldn.t verify/)],
    ['bad request', [() => fakeResponse({ status: 400 })], s.frag, locked(/isn\u2019t valid/)],
    ['unexpected', [() => ({ ok: true, status: 200, headers: { get() { throw new Error('boom'); } } })], s.frag,
      locked(/^Something went wrong opening this secret\. Try again\.$/)],
    ['gone 404', [() => fakeResponse({ status: 404 })], s.frag, gone],
    ['gone 410', [() => fakeResponse({ status: 410 })], s.frag, gone]
  ];
  for (const [name, handlers, frag, check] of cases) {
    await t.test(name, async (st) => {
      const calls = installFetch(handlers);
      const d = boot(st, BASE + ID + frag);
      d.open();
      await waitFor(() => d.logs.error.length > 0 || d.$('view-gone').hidden === false);
      check(d);
      assert.equal(d.$('download-progress').hidden, true);
      d.open();
      assert.equal(calls.length, 1);
    });
  }
});

test('a malformed envelope is reported and not acknowledged', async (t) => {
  const bad = new Uint8Array([0x47, 0x4f, 0x4e, 0x45, 0x32, 0, 0, 0, 0, 0, 0, 2, 0x7b, 0x7d]);
  const s = await sealed(bad);
  const calls = installFetch([s.get]);
  const { $, logs, open } = boot(t, BASE + ID + s.frag);
  open();
  await waitFor(() => logs.error.length >= 2);
  assert.match(logs.error[0], /invalid envelope/);
  assert.equal($('consume-error-text').textContent, 'This secret\u2019s contents are damaged. Ask the sender to share it again.');
  assert.ok(disabled($));
  assert.equal(calls.length, 1);
});

test('an insecure page without WebCrypto locks Open before fetching', (t) => {
  const calls = installFetch([]);
  const real = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: {} });
  t.after(() => Object.defineProperty(globalThis, 'crypto', real));
  const { $, open } = boot(t, BASE + ID + VALID_FRAG);
  assert.equal($('consume-error').hidden, true);
  assert.ok(disabled($));
  open();
  assert.match($('consume-error-text').textContent, /secure \(HTTPS\) pages.*Nothing was downloaded/);
  assert.ok(disabled($));
  open();
  assert.equal(calls.length, 0);
});

test('a link pasted into the tab recovers the incomplete-link page, once', async (t) => {
  const s = await sealed('pasted back');
  const calls = installFetch([s.get, () => fakeResponse({ status: 204 })]);
  const { $, env, open } = boot(t, BASE + ID);
  const paste = (hash) => {
    globalThis.location.hash = hash;
    env.windowListeners.hashchange();
  };
  open();
  assert.match($('consume-error-text').textContent, /everything after the #/);
  assert.ok(disabled($));

  paste('');
  assert.ok(disabled($));
  paste('#v1:short');
  assert.equal($('consume-error').hidden, true);
  assert.equal(disabled($), false);
  open();
  assert.match($('consume-error-text').textContent, /everything after the #/);
  assert.ok(disabled($));
  assert.equal(calls.length, 0);

  paste(s.frag);
  assert.equal($('consume-error').hidden, true);
  assert.equal(disabled($), false);
  assert.equal(globalThis.location.hash, '');
  assert.deepEqual(env.replaced, [`/secret/${ID}`, `/secret/${ID}`, `/secret/${ID}`]);
  open();
  await waitFor(() => $('view-revealed').hidden === false);
  assert.equal($('secret-output').textContent, 'pasted back');
  assert.equal(calls.length, 2);

  // A page set up for a valid link ignores later changes: no second claim.
  paste(s.frag);
  assert.equal(env.replaced.length, 3);
  open();
  assert.equal(calls.length, 2);
});

test('a link pasted into an insecure page does not unlock Open', (t) => {
  installFetch([]);
  const real = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: {} });
  t.after(() => Object.defineProperty(globalThis, 'crypto', real));
  const { $, env } = boot(t, BASE + ID + VALID_FRAG);
  env.windowListeners.hashchange();
  assert.ok(disabled($));
});

test('the key leaves the address bar once read; a reload says the link is incomplete', async (t) => {
  const s = await sealed('kept in memory');
  const calls = installFetch([s.get, () => fakeResponse({ status: 204 })]);
  const a = boot(t, BASE + ID + s.frag);
  assert.deepEqual(a.env.replaced, [`/secret/${ID}`]);
  assert.equal(globalThis.location.hash, '');
  a.open();
  await waitFor(() => a.$('view-revealed').hidden === false);
  assert.equal(a.$('secret-output').textContent, 'kept in memory');
  assert.equal(calls.length, 2);

  const b = boot(t, BASE + ID);
  b.open();
  assert.match(b.$('consume-error-text').textContent, /everything after the #/);
  assert.ok(disabled(b.$));
  assert.equal(calls.length, 2);
});

test('a rate-limited claim leaves Open usable, with no automatic retry, and works later', async (t) => {
  const s = await sealed('after the limit');
  const calls = installFetch([() => fakeResponse({ status: 429 }), s.get, () => fakeResponse({ status: 204 })]);
  const { $, open } = boot(t, BASE + ID + s.frag);
  open();
  await waitFor(() => !$('consume-error').hidden);
  assert.match($('consume-error-text').textContent, /Too many requests/);
  assert.equal(disabled($), false);
  assert.equal(calls.length, 1);

  open();
  await waitFor(() => $('view-revealed').hidden === false);
  assert.equal($('secret-output').textContent, 'after the limit');
});
