const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../web/static/js/components/contacts/Contacts.js'), 'utf8');

function harness() {
  const context = {
    useCallback: fn => fn,
    listReq: { current: 0 }, contactsRef: { current: [] },
    loadedFilterKeyRef: { current: null }, filterKeyRef: { current: '["",false]' },
    showArchivedRef: { current: false }, selectedPhones: [], contacts: [], loading: false,
    setSelectedPhones(value) { context.selectedPhones = typeof value === 'function' ? value(context.selectedPhones) : value; },
    setContacts(value) { context.contacts = value; },
    setLoading(value) { context.loading = value; },
    setSearch(value) { context.search = value; }, setCheckPhoneError() {},
    requests: [],
    getContacts(q, archived) { return new Promise(resolve => context.requests.push({ q, archived, resolve })); },
  };
  vm.createContext(context);
  for (const name of ['toggleSelect', 'selectAllContacts', 'handleSearchChange', 'fetchContacts']) {
    const start = source.indexOf(`  const ${name} = useCallback(`);
    const end = source.indexOf('\n  }, []);', start) + '\n  }, []);'.length;
    assert.ok(start > 0 && end > start, name);
    vm.runInContext(source.slice(start, end).replace(`const ${name}`, `globalThis.${name}`), context);
  }
  return context;
}
const flush = () => new Promise(resolve => setImmediate(resolve));

test('selects every one of 1000 filtered conversations, not a viewport of 50', () => {
  const ctx = harness();
  ctx.loadedFilterKeyRef.current = ctx.filterKeyRef.current;
  ctx.contactsRef.current = Array.from({ length: 1000 }, (_, i) => ({ phone: `55${i}` }));
  ctx.selectAllContacts();
  assert.equal(ctx.selectedPhones.length, 1000);
  ctx.toggleSelect('55500');
  assert.equal(ctx.selectedPhones.length, 999);
});

test('select all and individual selection wait for the current filter to load', () => {
  const ctx = harness();
  ctx.contactsRef.current = [{ phone: 'old' }];
  ctx.selectAllContacts(); ctx.toggleSelect('old');
  assert.equal(ctx.selectedPhones.length, 0);
});

test('changing search clears selection immediately and rejects a previous request during debounce', async () => {
  const ctx = harness();
  ctx.fetchContacts('');
  ctx.selectedPhones = ['old'];
  ctx.handleSearchChange('novo');
  assert.equal(ctx.selectedPhones.length, 0);
  ctx.requests[0].resolve({ ok: true, data: [{ phone: 'old' }] });
  await flush();
  assert.equal(ctx.contacts.length, 0);
  ctx.fetchContacts('novo');
  ctx.requests[1].resolve({ ok: true, data: [{ phone: 'new' }] });
  await flush();
  ctx.selectAllContacts();
  assert.deepEqual(Array.from(ctx.selectedPhones), ['new']);
});

test('failed requests never mark the new filter as ready for select all', async () => {
  const ctx = harness();
  ctx.contactsRef.current = [{ phone: 'old' }];
  ctx.handleSearchChange('novo'); ctx.fetchContacts('novo');
  ctx.requests[0].resolve({ ok: false });
  await flush(); ctx.selectAllContacts();
  assert.equal(ctx.selectedPhones.length, 0);
});
