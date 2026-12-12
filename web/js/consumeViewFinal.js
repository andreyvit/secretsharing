'use strict';

// Final consume view operations that combine status, message, and file modules.
(function consumeViewFinalModule() {
  if (window.goneConsumeViewFinal || !window.goneConsumeViewBase || !window.goneConsumeViewStatus || !window.goneConsumeViewMessages || !window.goneConsumeViewFiles) return;
  const ctx = window.goneConsumeViewBase;
  const dom = ctx.dom;
  const state = ctx.state;
  const status = window.goneConsumeViewStatus;
  const messages = window.goneConsumeViewMessages;
  const files = window.goneConsumeViewFiles;

  function showDecoded(decoded) {
    status.hideProgress();
    messages.showMessage(decoded.message);
    files.showFiles(decoded.files);
    state.revealed = true;
    messages.switchTo('revealed');
  }

  // cleanup runs when the page is left. Besides zeroing what it holds, it
  // takes a revealed secret off the screen and shows the gone view, so a page
  // restored from the back-forward cache holds no secret text or files.
  function cleanup() {
    state.urls.forEach(function (u) { URL.revokeObjectURL(u); });
    state.urls = [];
    if (state.plaintext) state.plaintext.fill(0);
    if (!state.revealed) return;
    state.revealed = false;
    if (dom.output) dom.output.textContent = '';
    if (dom.messagePanel) dom.messagePanel.hidden = true;
    files.clear();
    messages.switchTo('gone');
  }

  window.goneConsumeViewFinal = Object.freeze({
    showDecoded: showDecoded,
    showGone: function () { messages.switchTo('gone'); },
    showAckResult: function (ok) {
      if (dom.deleted) dom.deleted.hidden = !ok;
      if (dom.ackWarning) dom.ackWarning.hidden = ok;
    },
    guardUnload: function (ev) { if (state.pending <= 0) return; ev.preventDefault(); ev.returnValue = ''; },
    keepPlaintext: function (bytes) { state.plaintext = bytes; },
    cleanup: cleanup
  });
})();
