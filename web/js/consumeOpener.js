'use strict';

// The Open button flow shared by the secret page and the request page: claim
// (streamed GET) -> decrypt -> decode -> ack (DELETE). The ciphertext is only
// deleted from the server once the full payload has been received and authenticated.
(function consumeOpenerModule() {
  if (window.goneConsumeOpener) return;
  const util = window.goneUtil;
  const api = window.goneConsumeApi;
  const view = window.goneConsumeView;
  if (!util || !util.allPresent([window.goneEnvelope, api, view])) return;

  const MALFORMED = 'js.consume.damaged';
  const UNEXPECTED = 'js.consume.unexpected';

  function decodeEnvelope(plaintext) {
    try {
      return window.goneEnvelope.decode(plaintext);
    } catch (e) {
      console.error('[gone] invalid envelope', e);
      throw api.FetchError(MALFORMED, false);
    }
  }

  // run claims, decrypts and renders, then acknowledges deletion. claim
  // persists across attempts so a retry presents the same claim token.
  async function run(source, claim) {
    const t0 = performance.now();
    view.setStatus('js.consume.retrieving');
    const fetched = await api.fetchWithRetry(claim, view.setProgress);
    util.logTiming('consume_fetch', t0, performance.now());
    const plaintext = await source.decrypt(fetched);
    view.keepPlaintext(plaintext);
    view.showDecoded(decodeEnvelope(plaintext));
    util.logTiming('consume_total', t0, performance.now());
    const acked = await api.acknowledge(claim);
    view.showAckResult(acked);
    if (source.onOpened) source.onOpened(acked);
  }

  // create returns the Open button handler for source:
  //   decrypt(fetched): Promise of the plaintext for a {resp, body} download;
  //   wipe(): zeroes the key material when the page is left.
  //   onGone(), onOpened(acked): optional notifications.
  // Retryable failures leave the button usable; anything else locks it.
  function create(source) {
    const claim = { token: '' };
    const flags = { busy: false, done: false, guarded: false };


    function onPageHide() {
      view.cleanup();
      source.wipe();
      flags.done = true;
      view.disableOpen();
    }

    function onBeforeUnload(ev) {
      view.guardUnload(ev);
    }

    function settleGone() {
      view.showGone();
      if (source.onGone) source.onGone();
    }

    function fail(e) {
      if (flags.done) { // wiped by pagehide mid-attempt
        view.setOpening(false);
        return;
      }
      const known = api.isFetchError(e);
      flags.busy = false;
      flags.done = !(known && e.retryable);
      view.setOpening(false);
      if (api.isGone(e)) {
        settleGone();
        return;
      }
      console.error('[gone] consume error', known ? e.message : e);
      view.showError(known ? e.message : UNEXPECTED);
      if (flags.done) view.disableOpen();
    }

    return function open() {
      if (flags.busy || flags.done) return;
      flags.busy = true;
      view.clearError();
      view.setOpening(true);
      if (!flags.guarded) {
        flags.guarded = true;
        window.addEventListener('beforeunload', onBeforeUnload);
        window.addEventListener('pagehide', onPageHide);
      }
      run(source, claim).then(function () { flags.done = true; }, fail);
    };
  }

  window.goneConsumeOpener = Object.freeze({ create: create });
})();
