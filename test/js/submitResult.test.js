'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { reset, load, h } = require('./harness');

// page builds the compose and result views; omit lists ids to leave out.
function page(omit) {
  const skip = new Set(omit || []);
  const env = reset();
  const make = (id, tag, props, kids) => (skip.has(id) ? null : h(tag, Object.assign({ id }, props), kids));
  const nodes = {
    compose: make('compose', 'div'),
    view: make('result', 'div', { hidden: true }),
    heading: make('result-heading', 'h1'),
    input: make('share-link', 'input'),
    label: h('span', { textContent: 'Copy link' }),
    status: make('copy-status', 'span'),
  };
  nodes.btn = make('copy-link', 'button', {}, [h('svg'), nodes.label]);
  const kids = [nodes.heading, nodes.input, nodes.btn, nodes.status].filter(Boolean);
  if (nodes.view) nodes.view.append(...kids);
  env.document.body.append(...[nodes.compose, nodes.view].filter(Boolean));
  load('util', 'submitResult');
  return Object.assign({ env, panel: window.goneResultPanel }, nodes);
}

test('requires util; loads once', () => {
  reset();
  load('submitResult');
  assert.equal(window.goneResultPanel, undefined);
  const p = page();
  load('submitResult');
  assert.equal(window.goneResultPanel, p.panel);
  assert.ok(Object.isFrozen(p.panel));
});

test('show fills the link, swaps views and focuses the heading', () => {
  const p = page();
  const at = '2030-01-02T03:04:05Z';
  const view = p.panel.show({ shareURL: 'https://gone.test/secret/x#k', expiresAt: at });
  assert.equal(view, p.view);
  assert.equal(p.input.value, 'https://gone.test/secret/x#k');
  assert.equal(p.compose.hidden, true);
  assert.equal(p.view.hidden, false);
  assert.equal(p.env.document.title, 'Secret Sharing \u00b7 Your link is ready');
  assert.equal(p.env.document.activeElement, p.heading);
});

test('focus:false and missing optional nodes are tolerated', () => {
  const p = page(['compose', 'result-heading', 'result-expiry', 'copy-status']);
  assert.equal(p.panel.show({ shareURL: 'u', expiresAt: 0, focus: false }), p.view);
  assert.equal(p.env.document.activeElement, null);
  const q = page();
  q.panel.show({ shareURL: 'u', expiresAt: 0, focus: false });
  assert.equal(q.env.document.activeElement, null);
});

test('show returns null when required nodes are missing', () => {
  for (const id of ['result', 'share-link', 'copy-link']) {
    const p = page([id]);
    assert.equal(p.panel.show({ shareURL: 'u', expiresAt: 0 }), null, id);
  }
});

test('copy button copies and announces, or selects the link on failure', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const p = page();
  p.panel.show({ shareURL: 'https://gone.test/s#k', expiresAt: 0 });
  p.panel.show({ shareURL: 'https://gone.test/s#k2', expiresAt: 0 });
  await p.btn.click().settled;
  assert.equal(p.env.clipboard.text, 'https://gone.test/s#k2');
  assert.equal(p.label.textContent, 'Copied');
  assert.equal(p.status.textContent, 'Link copied to clipboard.');
  t.mock.timers.tick(2200);
  p.env.clipboard.fail = true;
  await p.btn.click().settled;
  assert.equal(p.input.selected, true);
  assert.equal(p.env.document.activeElement, p.input);
  assert.match(p.status.textContent, /press Ctrl\+C/);
  assert.equal(p.label.textContent, 'Copy link');
});



// qrPage adds the QR button, figure and code box to page(); with loads the QR
// modules before the result panel.
function qrPage(withQr, omit) {
  const p = page(omit);
  const skip = new Set(omit || []);
  const make = (id, tag, props) => (skip.has(id) ? null : h(tag, Object.assign({ id }, props)));
  p.qrBtn = make('qr-toggle', 'button', { hidden: true, attrs: { 'aria-expanded': 'false' } });
  p.qrCode = make('share-qr-code', 'div');
  p.qrFigure = make('share-qr', 'figure', { hidden: true });
  if (p.qrFigure && p.qrCode) p.qrFigure.appendChild(p.qrCode);
  p.view.append(...[p.qrBtn, p.qrFigure].filter(Boolean));
  if (withQr) load('qr', 'submitQr');
  return p;
}

test('show offers the QR button, closed, for each new link', () => {
  const p = qrPage(true);
  p.panel.show({ shareURL: 'https://gone.test/s#k', expiresAt: 0 });
  assert.equal(p.qrBtn.hidden, false);
  p.qrBtn.click();
  assert.equal(p.qrFigure.hidden, false);
  assert.equal(p.qrCode.children.length, 1);
  p.panel.show({ shareURL: 'https://gone.test/s#k2', expiresAt: 0 });
  assert.equal(p.qrFigure.hidden, true);
  assert.equal(p.qrBtn.getAttribute('aria-expanded'), 'false');
});

test('the QR button stays hidden without its module or markup', () => {
  const p = qrPage(false);
  p.panel.show({ shareURL: 'u', expiresAt: 0 });
  assert.equal(p.qrBtn.hidden, true);
  for (const id of ['qr-toggle', 'share-qr', 'share-qr-code']) {
    const q = qrPage(true, [id]);
    assert.equal(q.panel.show({ shareURL: 'u', expiresAt: 0 }), q.view, id);
    if (q.qrBtn) assert.equal(q.qrBtn.hidden, true, id);
  }
});
