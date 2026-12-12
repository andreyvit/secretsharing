'use strict';

// Decryption and protocol verification for consumed secrets.
(function consumeApiCryptoModule() {
  if (window.goneConsumeApiCrypto || !window.goneConsumeApiErrors || !window.goneCrypto) return;
  const errs = window.goneConsumeApiErrors;
  const NONCE_BYTES = 12;

  function readNonce(resp, frag) {
    if (resp.headers.get('X-Gone-Version') !== String(frag.version)) throw errs.FetchError('js.consume.unsupportedVersion', false);
    let nonce;
    try {
      nonce = window.goneCrypto.b64urlDecode(resp.headers.get('X-Gone-Nonce') || '');
    } catch {
      nonce = null;
    }
    if (!nonce || nonce.length !== NONCE_BYTES) throw errs.FetchError(errs.VERIFY_ERROR, false);
    return nonce;
  }

  async function decrypt(resp, ciphertext, frag) {
    let plaintext;
    try {
      const nonce = readNonce(resp, frag);
      plaintext = await window.goneCrypto.decrypt(ciphertext, nonce, frag.key);
    } catch (e) {
      throw errs.isFetchError(e) ? e : errs.FetchError(errs.VERIFY_ERROR, false);
    } finally {
      frag.key.fill(0);
      ciphertext.fill(0);
    }
    return plaintext;
  }

  window.goneConsumeApiCrypto = Object.freeze({ decrypt: decrypt });
})();
