const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..');
const load = (rel) => import(pathToFileURL(path.join(root, rel)).href);
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('the response is recognised only by the server code, not by the wording', async () => {
  const { isStorageFullResponse, STORAGE_FULL_CODE } = await load('web/static/js/utils/storageFull.js');
  assert.equal(STORAGE_FULL_CODE, 'storage_full');
  assert.equal(isStorageFullResponse({ ok: false, error: 'x', error_code: 'storage_full' }), true);
  // Other failures of Baixar keep the old red text in the bubble.
  assert.equal(isStorageFullResponse({ ok: false, error: 'Esse arquivo não está mais disponível no WhatsApp.' }), false);
  assert.equal(isStorageFullResponse({ ok: false, error: 'x', error_code: 'other' }), false);
  assert.equal(isStorageFullResponse({ ok: true, data: {} }), false);
  assert.equal(isStorageFullResponse(null), false);
  assert.equal(isStorageFullResponse(undefined), false);
});

test('the code matches the one the server sends', () => {
  const py = read('server/media_policy.py');
  assert.match(py, /STORAGE_FULL_CODE = "storage_full"/);
});

test('without a mounted host nothing opens and the caller falls back to the error text', async () => {
  const m = await load('web/static/js/utils/storageFull.js');
  assert.equal(m.showStorageFull(), false);
  assert.equal(m.isStorageFullOpen(), false);
});

test('show/hide notify the host, once per change', async () => {
  const m = await load('web/static/js/utils/storageFull.js');
  let calls = 0;
  const off = m.subscribeStorageFull(() => { calls += 1; });
  assert.equal(m.showStorageFull(), true);
  assert.equal(m.isStorageFullOpen(), true);
  assert.equal(calls, 1);
  m.hideStorageFull();
  assert.equal(m.isStorageFullOpen(), false);
  assert.equal(calls, 2);
  m.hideStorageFull();            // already closed: nothing to announce
  assert.equal(calls, 2);
  off();
  assert.equal(m.showStorageFull(), false);   // host gone again
});

test('the popup tells the person what happened and what to do', async () => {
  const { STORAGE_FULL_TEXT: t } = await load('web/static/js/utils/storageFull.js');
  assert.match(t.message, /bloqueado/);
  assert.match(t.message, /armazenamento/);
  assert.match(t.message, /Arquivos/);
  assert.match(t.hint, /Arquivos/);
  assert.match(t.hint, /apague/);
  assert.equal(t.confirmLabel, 'Ir para Arquivos');
});

test('Baixar opens the popup instead of printing the error in the bubble', () => {
  const src = read('web/static/js/components/contacts/MediaPlaceholder.js');
  assert.match(src, /isStorageFullResponse\(res\) && showStorageFull\(\)/);
  // The generic error handling is still there for every other failure.
  assert.match(src, /Não foi possível baixar agora\./);
});

test('the popup is mounted once at the app root and opens Arquivos', () => {
  const app = read('web/static/js/app.js');
  assert.match(app, /import \{ StorageFullHost \}/);
  assert.equal((app.match(/<\$\{StorageFullHost\} \/>/g) || []).length, 1);
  const modal = read('web/static/js/components/StorageFullModal.js');
  assert.match(modal, /nav\.push\('\/arquivos'\)/);
  assert.match(modal, /role="alertdialog"/);
  assert.match(modal, /'Escape'/);
});
