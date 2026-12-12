/* global Buffer, process */
'use strict';

// Interop bridge for test/cli_interop_test.go. It runs the browser's own
// crypto.js, fileMeta.js and envelope.js under the node test harness so the
// Go CLI can be checked against the exact code the web UI ships.
//
// Reads one JSON request on stdin and writes one JSON reply on stdout.
// Binary fields are standard base64, matching Go's encoding of []byte.
//
//     -> {"version","key","nonce","body"}     key is the base64url link key
//     -> {"message","files":[{"name","type","data"}]}
//   {"op":"decode","body"} -> {"message","files"} GONE2 decoder on plaintext
//   {"op":"fragment","fragment"} -> {"version","key"}   secret-link fragment
//
// On failure the script exits 1 and the last stderr line is the error code
// (or message); test/differential_*_test.go compare it with the Go verdict.

const { reset, load } = require('../js/harness');

const b64 = (bytes) => Buffer.from(bytes).toString('base64');
const bytes = (s) => new Uint8Array(Buffer.from(s || '', 'base64'));

// modules installs the fake browser and loads the sealing modules. Module
// load banners go to stderr so stdout carries only the reply.
function modules() {
  console.log = (...args) => process.stderr.write(args.join(' ') + '\n');
  reset();
  load('crypto', 'fileMeta', 'envelope');
  return { gc: window.goneCrypto, env: window.goneEnvelope };
}

async function seal(m, req) {
  const files = (req.files || []).map((f) => ({ name: f.name, type: f.type, bytes: bytes(f.data) }));
  const plaintext = m.env.encode(req.message || '', files);
  const key = m.gc.generateKey();
  const out = await m.gc.encrypt(plaintext, key);
  return {
    version: m.gc.version,
    key: m.gc.exportKeyB64(key),
    nonce: b64(out.nonce),
    body: b64(out.ciphertext)
  };
}

// open decrypts and decodes req as the browser's consume flow does.
async function open(m, req) {
  const frag = m.gc.parseFragment('v' + req.version + ':' + req.key);
  const pt = await m.gc.decrypt(bytes(req.body), bytes(req.nonce), frag.key);
  return decoded(m, pt);
}

// decoded returns the bridge reply for decrypted plaintext.
function decoded(m, pt) {
  const p = m.env.decode(new Uint8Array(pt));
  return { message: p.message, files: p.files.map((f) => ({ name: f.name, type: f.type, data: b64(f.bytes) })) };
}

// decode runs the browser's GONE2 decoder on raw plaintext. A header that
// is not JSON is reported as the code "json".
function decode(m, req) {
  try {
    return decoded(m, bytes(req.body));
  } catch (e) {
    throw e instanceof SyntaxError ? Object.assign(new Error('json'), { code: 'json' }) : e;
  }
}

// fragment parses a secret-link fragment as the consume page does.
function fragment(m, req) {
  const f = m.gc.parseFragment(req.fragment);
  return { version: f.version, key: b64(f.key) };
}

const OPS = {
  seal: seal, open: open,
  decode: decode, fragment: fragment
};

// main dispatches one request read from stdin.
async function main() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  const req = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const m = modules();
  const op = Object.hasOwn(OPS, req.op) ? OPS[req.op] : null;
  if (!op) throw new Error('unknown op');
  const result = await op(m, req);
  process.stdout.write(JSON.stringify(result));
}

main().catch((e) => {
  process.stderr.write(String((e && e.code) || (e && e.message) || e) + '\n');
  process.exit(1);
});
