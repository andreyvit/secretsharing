'use strict';

// Submit flow actions: validate, encrypt, upload, and render the result.
(function submitRunModule() {
  if (window.goneSubmitRun || !window.goneSubmitDom || !window.goneSubmitState || !window.goneSubmitUi) return;
  const ctx = window.goneSubmitDom;
  const state = window.goneSubmitState;
  const ui = window.goneSubmitUi;

  const NO_CRYPTO = 'js.submit.noCrypto';
  const BAD_ID = 'js.upload.badId';

  // sendTarget is the default target: a new secret under a fresh key
  // (v1), shown in the result panel. A page can
  // define window.goneSubmitTarget with the same {encrypt, upload, show,
  // wipe} shape to send the form somewhere else.
  const sendTarget = {
    encrypt: function (message, files) { return ctx.uploader.encryptSelection(message, files); },
    upload: function (enc, onProgress) { return ctx.uploader.upload(enc.encResult, onProgress); },
    show: function (json, enc) {
      const shareURL = ctx.uploader.buildShareURL(json.id, enc.keyBytes);
      if (!shareURL) throw new Error(BAD_ID);
      window.goneResultPanel.show({
        shareURL: shareURL,
        manageURL: ctx.uploader.buildManageURL(json.id, json.manage_token),
        expiresAt: json.expires_at
      });
    },
    wipe: function (enc) { enc.keyBytes.fill(0); }
  };
  const target = window.goneSubmitTarget || sendTarget;

  async function encryptCurrent(message) {
    if (!window.goneUtil.cryptoAvailable()) {
      ui.failSubmission('[gone] WebCrypto unavailable (insecure context)', new Error('crypto.subtle missing'), NO_CRYPTO);
      return null;
    }
    ui.setButtonLabel('js.submit.encrypting');
    try {
      return await target.encrypt(message, state.selection.files());
    } catch (e) {
      ui.failSubmission('[gone] encryption failed', e, (e && e.userMessage) || 'js.submit.encryptFailed');
      return null;
    }
  }

  async function runSubmission() {
    const t0 = performance.now();
    const message = ctx.els.textarea.value;
    const enc = await encryptCurrent(message);
    if (!enc) return;
    try {
      const json = await target.upload(enc, ui.setUploadProgress);
      ui.secureWipe(message);
      state.selection.clear();
      ctx.util.logTiming('total_submit_cycle', t0, performance.now());
      target.show(json, enc);
    } catch (e) {
      ui.failSubmission('[gone] upload failed', e, ctx.uploader.friendlyError(e));
    } finally {
      target.wipe(enc);
    }
  }

  // submitProblem returns why the form can't be sent ({key, args}), or ''.
  function submitProblem() {
    if (state.isEmpty()) return { key: 'js.submit.empty' };
    return state.currentProblem(state.currentSize());
  }

  function handleSubmit(ev) {
    ev.preventDefault();
    if (ctx.busy) return;
    const problem = submitProblem();
    if (problem) {
      ui.showError(problem);
      return;
    }
    ui.clearError();
    ui.setBusy(true);
    runSubmission();
  }

  window.goneSubmitRun = { handleSubmit: handleSubmit, runSubmission: runSubmission };
})();
