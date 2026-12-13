'use strict';
const $ = (selector) => document.querySelector(selector);
const brand = document.title;
const recipient = location.pathname !== '/';
let fragment = location.hash;
if (fragment) history.replaceState(null, '', location.pathname);

function show(id) {
  for (const section of document.querySelectorAll('section')) section.hidden = section.id !== id;
  $('#status').textContent = '';
  const title = $('section:not([hidden]) h1');
  title.tabIndex = -1;
  title.focus();
  document.title = brand + ' · ' + title.textContent;
}

const languages = JSON.parse($('#translations').textContent);
let t;
function translate(lang) {
  t = languages[lang];
  document.documentElement.lang = $('#language').value = lang;
  $('#locale').textContent = lang.slice(0, 2).toUpperCase();
  $('#language').ariaLabel = t.language;
  $('#theme').ariaLabel = t.darkMode;
  $('#secret').ariaLabel = $('#secret').placeholder = t.messagePlaceholder;
  $('#link').ariaLabel = t.copyLink;
  for (const el of document.querySelectorAll('[data-t]')) {
    const [start, accent, end] = t[el.dataset.t].split('|');
    el.textContent = start;
    if (accent) {
      const span = document.createElement('span');
      span.className = 'accent';
      span.textContent = accent;
      el.append(span, end || '');
    }
  }
  const title = $('section:not([hidden]) h1');
  if (title) document.title = brand + ' · ' + title.textContent;
}
function theme(dark) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('#theme').ariaPressed = String(dark);
}
let lang = navigator.language.split('-')[0];
if (lang === 'pt') lang = 'pt-BR';
let mode;
try {
  lang = localStorage.getItem('gone.lang') || document.cookie.match(/(?:^|; )gone_lang=([a-zA-Z-]+)/)?.[1] || lang;
  mode = localStorage.getItem('gone.theme');
} catch {}
translate(Object.hasOwn(languages, lang) ? lang : 'en');
theme(mode ? mode === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
$('#language').onchange = (e) => {
  translate(e.target.value);
  try {
    localStorage.setItem('gone.lang', e.target.value);
  } catch {}
};
$('#theme').onclick = () => {
  theme(document.documentElement.dataset.theme !== 'dark');
  try {
    localStorage.setItem('gone.theme', document.documentElement.dataset.theme);
  } catch {}
};

// Gone v1: a random key in the URL fragment, a 12-byte nonce and AES-GCM ciphertext on disk.
const utf8 = new TextEncoder();
const text = new TextDecoder('utf-8', { fatal: true });
const magic = utf8.encode('GONE2\0\0\0');
const framed = (bytes) => magic.every((b, i) => bytes[i] === b);
const params = (iv) => ({ name: 'AES-GCM', iv, additionalData: utf8.encode('gone:v1') });
const importKey = (raw, use) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [use]);
const safeName = (name) =>
  name
    .replace(/[\p{Cc}\p{Cf}\\/]/gu, '_')
    .slice(0, 255)
    .replace(/^\.+/, '') || 'file';

// Keep the existing attachment format so previously shared links still work.
function pack(message, files) {
  const bytes = utf8.encode(message);
  if (!files.length && !framed(bytes)) return new Blob([bytes]);
  const metadata = files.map((f) => ({ name: safeName(f.name), size: f.size, type: f.type }));
  const header = utf8.encode(JSON.stringify({ v: 2, msg: bytes.length, files: metadata }));
  const length = new DataView(new ArrayBuffer(4));
  length.setUint32(0, header.length);
  return new Blob([magic, length, header, bytes, ...files]);
}

function unpack(bytes) {
  if (!framed(bytes)) return { message: text.decode(bytes), files: [] };
  const length = new DataView(bytes.buffer).getUint32(8);
  if (length > 16384) throw Error();
  let offset = 12 + length;
  const header = JSON.parse(text.decode(bytes.subarray(12, offset)));
  if (header.v !== 2 || !Array.isArray(header.files) || header.files.length > 10) throw Error();
  function take(n) {
    if (!Number.isSafeInteger(n) || n < 0 || offset + n > bytes.length) throw Error();
    offset += n;
    return bytes.subarray(offset - n, offset);
  }
  const message = text.decode(take(header.msg));
  const files = header.files.map(
    (f) => new File([take(f.size)], safeName(f.name), { type: 'application/octet-stream' }),
  );
  if (offset !== bytes.length) throw Error();
  return { message, files };
}

const uploads = [];
function fileRow(file, action, click) {
  const row = document.createElement('li');
  const name = document.createElement('span');
  name.textContent = safeName(file.name);
  const size = document.createElement('small');
  size.textContent = file.size < 1024 ? file.size + ' B' : Math.ceil(file.size / 1024) + ' KB';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn btn-secondary btn-small';
  button.dataset.t = action;
  button.textContent = t[action];
  button.onclick = () => {
    click();
    if (action === 'download') name.textContent = '✓ ' + safeName(file.name);
  };
  row.append(name, size, button);
  return row;
}
function update() {
  const message = $('#secret').value;
  if (!crypto.subtle) {
    $('#status').textContent = t.noCrypto;
    return;
  }
  const over = uploads.length > 10 || pack(message, uploads).size + 16 > 10 * 1024 * 1024;
  $('#status').textContent = over ? (uploads.length > 10 ? t.dropFiles : t.tooLarge) : '';
  $('#create').disabled = over || (!message && !uploads.length) || !crypto.subtle;
}
function add(files = []) {
  for (const f of files) {
    if (!uploads.some((a) => a.name === f.name && a.size === f.size && a.lastModified === f.lastModified))
      uploads.push(f);
  }
  $('#uploads').replaceChildren(
    ...uploads.map((file, i) =>
      fileRow(file, 'remove', () => {
        uploads.splice(i, 1);
        add();
      }),
    ),
  );
  update();
}
$('#secret').oninput = (e) => {
  e.target.style.height = 'auto';
  e.target.style.height = Math.min(640, e.target.scrollHeight + 2) + 'px';
  update();
};
$('#files').onchange = (e) => {
  add(e.target.files);
  e.target.value = '';
};
$('form').ondragover = (e) => {
  if (!e.dataTransfer.types.includes('Files')) return;
  e.preventDefault();
  $('#drop').classList.add('dragging');
};
$('form').ondragleave = () => $('#drop').classList.remove('dragging');
$('form').ondrop = (e) => {
  if (!e.dataTransfer.files.length) return;
  e.preventDefault();
  $('#drop').classList.remove('dragging');
  add(e.dataTransfer.files);
};

// XMLHttpRequest gives us progress in both directions.
function request(method, body) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, location.pathname);
    xhr.setRequestHeader('X-Secret', '1');
    xhr.responseType = body ? 'text' : 'arraybuffer';
    const transfer = body ? xhr.upload : xhr;
    transfer.onprogress = e => {
      if (e.lengthComputable && e.total) $('#status').textContent = Math.floor(100 * e.loaded / e.total) + '%';
    };
    xhr.onloadend = () => {
      if (xhr.status === 404 && !body) {
        show('gone');
        resolve(null);
      } else if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.response);
      else reject(Error(xhr.status === 429 ? t.tooMany : t.network));
    };
    xhr.send(body);
  });
}

$('form').onsubmit = async (e) => {
  e.preventDefault();
  if ($('#create').disabled) return;
  $('form').inert = true;
  $('#status').textContent = t.encrypting;
  $('#create').disabled = true;
  try {
    const key = crypto.getRandomValues(new Uint8Array(32));
    const nonce = crypto.getRandomValues(new Uint8Array(12));
    const plaintext = await pack($('#secret').value, uploads).arrayBuffer();
    const ciphertext = await crypto.subtle.encrypt(params(nonce), await importKey(key, 'encrypt'), plaintext);
    new Uint8Array(plaintext).fill(0);
    const id = await request('POST', new Blob([nonce, ciphertext]));
    if (!/^[a-f0-9]{32}$/.test(id)) throw Error();
    const encoded = btoa(String.fromCharCode(...key))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .slice(0, 43);
    $('#link').value = location.origin + '/secret/' + id + '#v1:' + encoded;
    $('form').reset();
    uploads.length = 0;
    $('#uploads').replaceChildren();
    show('result');
    $('#link').style.height = $('#link').scrollHeight + 2 + 'px';
  } catch (err) {
    $('#status').textContent = err.message === t.tooMany ? t.tooMany : t.network;
  } finally {
    $('form').inert = false;
    $('#create').disabled = false;
  }
};

const urls = new Map();
function download(file) {
  const a = document.createElement('a');
  a.download = file.name;
  if (!urls.has(file)) urls.set(file, URL.createObjectURL(file));
  a.href = urls.get(file);
  a.click();
}
$('#all').onclick = async () => {
  for (const button of document.querySelectorAll('#downloads button')) {
    if (!button.isConnected) break;
    button.click();
    await new Promise(resolve => setTimeout(resolve, 400));
  }
};
async function openSecret() {
  if (!/^#v1:[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(fragment)) {
    $('#status').textContent = t.badFragment;
    return;
  }
  $('#retry').hidden = true;
  $('#status').textContent = t.retrieving;
  let encrypted;
  try {
    const response = await request('POST');
    if (!response || !fragment) return;
    encrypted = new Uint8Array(response);
    const raw = Uint8Array.from(atob(fragment.slice(4).replaceAll('-', '+').replaceAll('_', '/')), (c) =>
      c.charCodeAt(0),
    );
    const bytes = new Uint8Array(
      await crypto.subtle.decrypt(
        params(encrypted.slice(0, 12)),
        await importKey(raw, 'decrypt'),
        encrypted.slice(12),
      ),
    );
    const { message, files } = unpack(bytes);
    bytes.fill(0);
    if (!fragment) return;
    $('pre').textContent = message;
    $('#message').hidden = !message;
    $('#downloads').replaceChildren(...files.map((f) => fileRow(f, 'download', () => download(f))));
    $('#all').hidden = files.length < 2;
    show('revealed');
  } catch (err) {
    if (!fragment) return;
    $('#retry').hidden = !!encrypted;
    $('#status').textContent = encrypted ? t.verify : err.message === t.tooMany ? t.tooMany : t.network;
  }
}
$('#retry').onclick = openSecret;
function clearSecret() {
  fragment = '';
  $('pre').textContent = $('#link').value = '';
  $('#downloads').replaceChildren();
  urls.forEach(URL.revokeObjectURL);
  urls.clear();
}
$('#delete').onclick = async () => {
  $('#delete').disabled = true;
  try {
    await request('DELETE');
    clearSecret();
    $('#gone h1').dataset.t = 'deleted';
    $('#gone p').hidden = true;
    translate($('#language').value);
    show('gone');
  } catch (err) {
    $('#status').textContent = err.message === t.tooMany ? t.tooMany : t.network;
  } finally {
    $('#delete').disabled = false;
  }
};
async function copy(el) {
  try {
    await navigator.clipboard.writeText(el.value ?? el.textContent);
    $('#status').textContent = t.copied;
  } catch {
    if (el.select) el.select();
    else getSelection().selectAllChildren(el);
    $('#status').textContent = t.copyFailed;
  }
}
$('#copyLink').onclick = () => copy($('#link'));
$('#copy').onclick = () => copy($('pre'));
window.addEventListener('hashchange', () => {
  if (location.hash) location.reload();
});
window.addEventListener('pagehide', () => {
  clearSecret();
  if (recipient) {
    $('#revealed').hidden = $('#retry').hidden = true;
    if ($('#gone').hidden) $('#status').textContent = t.badFragment;
  } else {
    show('compose');
    update();
  }
});
if (!recipient) show('compose');
if (!crypto.subtle) $('#status').textContent = t.noCrypto;
else if (recipient) openSecret();
