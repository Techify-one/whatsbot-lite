const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../web/static/js/utils/soundDedupe.js'), 'utf8');
const loaded = import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
const playOncePerBrowser = (...a) => loaded.then((m) => m.playOncePerBrowser(...a));

// Simula navigator.locks compartilhado entre "abas" (mesmo objeto).
function fakeLocks() {
  const held = new Set();
  return {
    request(name, opts, cb) {
      if (opts.ifAvailable && held.has(name)) return Promise.resolve(cb(null));
      held.add(name);
      return Promise.resolve(cb({ name })).finally(() => held.delete(name));
    },
  };
}
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

test('3 abas, mesmo evento → toca UMA vez', async () => {
  const locks = fakeLocks(); let n = 0;
  for (let i = 0; i < 3; i++) await playOncePerBrowser('ia_to_human', () => n++, { locks, windowMs: 40, hidden: false });
  await tick();
  assert.equal(n, 1);
});

test('eventos diferentes não se bloqueiam', async () => {
  const locks = fakeLocks(); let n = 0;
  await playOncePerBrowser('ia_to_human', () => n++, { locks, windowMs: 40, hidden: false });
  await playOncePerBrowser('mention', () => n++, { locks, windowMs: 40, hidden: false });
  await tick();
  assert.equal(n, 2);
});

test('depois da janela o mesmo evento toca de novo', async () => {
  const locks = fakeLocks(); let n = 0;
  await playOncePerBrowser('mention', () => n++, { locks, windowMs: 20, hidden: false });
  await tick(60);
  await playOncePerBrowser('mention', () => n++, { locks, windowMs: 20, hidden: false });
  await tick();
  assert.equal(n, 2);
});

test('aba oculta espera, e a visível ganha', async () => {
  const locks = fakeLocks(); const who = [];
  await playOncePerBrowser('ia_to_human', () => who.push('oculta'), { locks, windowMs: 80, hidden: true, hiddenDelayMs: 15 });
  await playOncePerBrowser('ia_to_human', () => who.push('visivel'), { locks, windowMs: 80, hidden: false });
  await tick(50);
  assert.deepEqual(who, ['visivel']);
});

test('sem Web Locks: claim em storage dedupe entre abas', async () => {
  const data = {}; const storage = { getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
  let n = 0;
  // 1ª "aba" grava claim; 2ª (outro tab id) simulada com claim pré-existente
  data['wb_sound_claim:x'] = JSON.stringify({ tab: 'outra', ts: 1000 });
  await playOncePerBrowser('x', () => n++, { locks: null, storage, now: () => 1200, windowMs: 1500, hidden: false });
  assert.equal(n, 0);
  await playOncePerBrowser('x', () => n++, { locks: null, storage, now: () => 5000, windowMs: 1500, hidden: false });
  assert.equal(n, 1);
});

test('sem locks nem storage → fail-open (toca)', async () => {
  let n = 0;
  await playOncePerBrowser('x', () => n++, { locks: null, storage: null, hidden: false });
  assert.equal(n, 1);
});
