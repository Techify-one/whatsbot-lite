const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..');
const load = (rel) => import(pathToFileURL(path.join(root, rel)).href);
const source = fs.readFileSync(path.join(root, 'web/static/js/components/contacts/Contacts.js'), 'utf8');

test('policy: only strictly more than 50 conversations ask for confirmation', async () => {
  const { needsBulkConfirm, bulkConfirmText, conversationsLabel } = await load('web/static/js/utils/bulkConfirmPolicy.js');
  for (const n of [0, 1, 49, 50]) assert.equal(needsBulkConfirm(n), false, String(n));
  for (const n of [51, 100, 30000]) assert.equal(needsBulkConfirm(n), true, String(n));
  assert.equal(needsBulkConfirm(NaN), false);
  assert.equal(conversationsLabel(1), '1 conversa');
  assert.equal(conversationsLabel(1250), `${(1250).toLocaleString('pt-BR')} conversas`);
  const t = bulkConfirmText({ action: 'Arquivar conversas', count: 80 });
  assert.equal(t.title, 'Arquivar conversas');
  assert.match(t.message, /80 conversas/);
});

test('confirmBulk resolves true at once up to 50, asks above, and never hangs without a UI', async () => {
  const mod = await load('web/static/js/utils/bulkConfirm.js');
  assert.equal(await mod.confirmBulk(50, { action: 'x' }), true);
  // Sem <BulkConfirmHost/> montado ninguém pode responder: não executa (e não pendura).
  assert.equal(await mod.confirmBulk(51, { action: 'x' }), false);
  let seen = 0;
  const off = mod.subscribePending(() => { seen++; });
  const answer = mod.confirmBulk(300, { action: 'Arquivar conversas' });
  const pending = mod.getPending();
  assert.equal(pending.count, 300);
  assert.equal(pending.action, 'Arquivar conversas');
  pending.resolve(true);
  assert.equal(await answer, true);
  assert.equal(mod.getPending(), null);
  const refused = mod.confirmBulk(300, { action: 'y' });
  mod.getPending().resolve(false);
  assert.equal(await refused, false);
  assert.ok(seen >= 4);
  off();
});

function harness(count) {
  const confirms = [];
  const calls = [];
  const ctx = {
    useCallback: fn => fn,
    loadedFilterKeyRef: { current: 'k' }, filterKeyRef: { current: 'k' },
    showArchivedRef: { current: false }, selectedRef: { current: null },
    selectedPhones: Array.from({ length: count }, (_, i) => `55${i}`),
    contactsRef: { current: Array.from({ length: count }, (_, i) => ({ phone: `55${i}`, tags: [] })) },
    setContacts() {}, setContactData() {}, setSelected() {}, goToContactList() {}, exitSelection() {},
    sortContacts: x => x, applyTagResults() {},
    answer: true,
    confirmBulk: async (n, opts) => { if (n > 50) { confirms.push({ n, action: opts.action }); return ctx.answer; } return true; },
    toggleContactAI: async (p) => { calls.push(['ai', p]); }, archiveContact: async (p) => { calls.push(['archive', p]); },
    pinContact: async (p) => { calls.push(['pin', p]); }, markAsRead: async (p) => { calls.push(['read', p]); },
    markAsUnread: async (p) => { calls.push(['unread', p]); }, updateContactTags: async (p) => { calls.push(['tags', p]); return { ok: true, data: { tags: [] } }; },
    confirms, calls,
  };
  vm.createContext(ctx);
  for (const name of ['_selectedTargets', 'handleBulkAI', 'handleBulkArchive', 'handleBulkTag', 'handleBulkRemoveAllTags', 'handleBulkPin', 'handleBulkMarkRead', 'handleBulkMarkUnread']) {
    const start = source.indexOf(`  const ${name} = useCallback(`);
    const tail = /\n  \}, \[[^\]]*\]\);/g;
    tail.lastIndex = start;
    const m = tail.exec(source);
    assert.ok(start > 0 && m, name);
    vm.runInContext(source.slice(start, m.index + m[0].length).replace(`const ${name}`, `globalThis.${name}`), ctx);
  }
  return ctx;
}

const ACTIONS = [
  ['handleBulkAI', true, 'Ativar a IA nas conversas'], ['handleBulkAI', false, 'Desativar a IA nas conversas'],
  ['handleBulkArchive', undefined, 'Arquivar conversas'], ['handleBulkPin', true, 'Fixar conversas'],
  ['handleBulkMarkRead', undefined, 'Marcar conversas como lidas'], ['handleBulkMarkUnread', undefined, 'Marcar conversas como não lidas'],
  ['handleBulkTag', 'VIP', 'Adicionar a tag "VIP"'],
];

test('every bulk action over 50 asks first, naming the action and the count', async () => {
  for (const [fn, arg, label] of ACTIONS) {
    const ctx = harness(120);
    await ctx[fn](arg);
    assert.deepEqual(ctx.confirms, [{ n: 120, action: label }], fn);
    assert.ok(ctx.calls.length > 0, `${fn} should run after confirming`);
  }
});

test('declining the confirmation sends nothing', async () => {
  for (const [fn, arg] of ACTIONS) {
    const ctx = harness(120);
    ctx.answer = false;
    await ctx[fn](arg);
    assert.equal(ctx.calls.length, 0, fn);
  }
});

test('50 or fewer conversations run without any confirmation', async () => {
  for (const [fn, arg] of ACTIONS) {
    const ctx = harness(50);
    ctx.answer = false;                       // se perguntasse, recusaria
    await ctx[fn](arg);
    assert.equal(ctx.confirms.length, 0, fn);
    assert.ok(ctx.calls.length > 0, fn);
  }
});
