const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const dir = path.join(__dirname, '../web/static/js/components/contacts');
const source = fs.readFileSync(path.join(dir, 'ConversationSearch.js'), 'utf8');

function harness() {
  const state = [], refs = [], requests = [], effects = [];
  let index = 0, refIndex = 0, effectIndex = 0;
  const ctx = {
    selected: 'first', AbortController, Boolean, Error,
    useState(initial) {
      const i = index++;
      if (!(i in state)) state[i] = typeof initial === 'function' ? initial() : initial;
      return [state[i], value => { state[i] = typeof value === 'function' ? value(state[i]) : value; }];
    },
    useRef(initial) { const i = refIndex++; return refs[i] ||= { current: initial }; },
    useEffect(effect, deps) {
      const i = effectIndex++;
      const old = effects[i];
      if (!old || deps.some((d, j) => d !== old.deps[j])) effects[i] = { effect, deps, pending: true, cleanup: old?.cleanup };
    },
    setTimeout(fn) { ctx.timer = fn; return 1; },
    clearTimeout() { ctx.timer = null; },
    searchConversationMessages(phone, query, before, signal) {
      return new Promise((resolve, reject) => requests.push({ phone, query, before, signal, resolve, reject }));
    },
  };
  vm.createContext(ctx);
  vm.runInContext(source.slice(source.indexOf('const emptyPage')).replace('export function', 'function') +
    '\nglobalThis.render = useConversationSearch;', ctx);
  function render() {
    index = refIndex = effectIndex = 0;
    ctx.actions = ctx.render(ctx.selected);
  }
  function runEffects() {
    for (const item of effects) if (item.pending) {
      item.cleanup?.(); item.cleanup = item.effect(); item.pending = false;
    }
  }
  render(); runEffects();
  return { ctx, state, requests, effects, render, runEffects };
}
function opened() { const h = harness(); h.ctx.actions.open(); h.render(); return h; }
const flush = () => new Promise(resolve => setImmediate(resolve));
const page = (id, more = false) => ({ ok: true, data: { results: [{ id, snippet: 'texto', ts: 1 }], has_more: more, next_before: more ? id : null } });

test('starts global, opens selected scope and requests focus', () => {
  const h = harness();
  assert.equal(h.ctx.actions.phone, null);
  h.ctx.actions.open(); h.render();
  assert.equal(h.ctx.actions.phone, 'first');
  assert.equal(h.ctx.actions.visible, true);
  assert.equal(h.ctx.actions.focusNonce, 1);
});

test('debounces, uses only selected contact, skips empty queries', async () => {
  const h = opened();
  h.ctx.actions.changeQuery('antigo'); h.ctx.actions.changeQuery('novo');
  assert.equal(h.requests.length, 0);
  h.ctx.timer();
  assert.equal(h.requests[0].phone, 'first');
  assert.equal(h.requests[0].query, 'novo');
  h.requests[0].resolve(page(3)); await flush(); h.render();
  assert.equal(h.ctx.actions.page.results[0].id, 3);
  h.ctx.actions.changeQuery(''); h.render();
  assert.equal(h.ctx.actions.page.results.length, 0);
  assert.equal(h.ctx.actions.loading, false);
  assert.equal(h.ctx.timer, null);
});

test('rejects stale responses during debounce and after scope exit', async () => {
  const h = opened();
  h.ctx.actions.changeQuery('antigo'); h.ctx.timer();
  h.ctx.actions.changeQuery('novo');
  assert.equal(h.requests[0].signal.aborted, true);
  h.requests[0].resolve(page(1)); await flush(); h.render();
  assert.equal(h.ctx.actions.page.results.length, 0);
  h.ctx.timer(); h.ctx.actions.exit();
  h.requests[1].resolve(page(2)); await flush(); h.render();
  assert.equal(h.ctx.actions.phone, null);
  assert.equal(h.ctx.actions.page.results.length, 0);
});

test('pagination retries without losing results', async () => {
  const h = opened();
  h.ctx.actions.changeQuery('texto'); h.ctx.timer();
  h.requests[0].resolve(page(3, true)); await flush(); h.render();
  h.ctx.actions.loadMore();
  assert.equal(h.requests[1].before, 3);
  h.requests[1].reject(new Error('network')); await flush(); h.render();
  assert.ok(h.ctx.actions.error);
  h.ctx.actions.loadMore(); h.requests[2].resolve(page(2)); await flush(); h.render();
  assert.deepEqual(Array.from(h.ctx.actions.page.results, x => x.id), [3, 2]);
  assert.equal(h.ctx.actions.error, '');
});

test('mobile hide and reopen preserve query/results and renew focus request', async () => {
  const h = opened();
  h.ctx.actions.changeQuery('texto'); h.ctx.timer();
  h.requests[0].resolve(page(3)); await flush(); h.render();
  h.ctx.actions.hide(); h.render();
  assert.equal(h.ctx.actions.visible, false);
  h.ctx.actions.open(); h.render();
  assert.equal(h.ctx.actions.visible, true);
  assert.equal(h.ctx.actions.query, 'texto');
  assert.equal(h.ctx.actions.page.results[0].id, 3);
  assert.equal(h.ctx.actions.focusNonce, 2);
});

test('contact switch invalidates synchronously and resets scope on effect', async () => {
  const h = opened();
  h.ctx.actions.changeQuery('texto'); h.ctx.timer();
  h.ctx.selected = 'second'; h.render();
  assert.equal(h.requests[0].signal.aborted, true);
  h.requests[0].resolve(page(1)); await flush();
  h.runEffects(); h.render();
  assert.equal(h.ctx.actions.phone, null);
  assert.equal(h.ctx.actions.query, '');
  h.ctx.actions.open(); h.render();
  assert.equal(h.ctx.actions.phone, 'second');
});

test('unmount cancels timers and pending requests', async () => {
  const h = opened();
  h.ctx.actions.changeQuery('texto'); h.ctx.timer();
  h.effects[1].cleanup();
  h.requests[0].resolve(page(1)); await flush(); h.render();
  assert.equal(h.requests[0].signal.aborted, true);
  assert.equal(h.ctx.actions.page.results.length, 0);
});

test('composition reuses sidebar input, isolates global query and keeps jump navigation', () => {
  const detail = fs.readFileSync(path.join(dir, 'ContactDetail.js'), 'utf8');
  const list = fs.readFileSync(path.join(dir, 'ContactList.js'), 'utf8');
  const contacts = fs.readFileSync(path.join(dir, 'Contacts.js'), 'utf8');
  assert.doesNotMatch(detail, /<\$\{ConversationSearch\}/);
  assert.match(detail, /onClick=\$\{onSearchConversation\}/);
  assert.match(list, /ref=\$\{searchInput\}/);
  assert.match(list, /onSearchResult\(result.id\)/);
  assert.match(list, /onClick=\$\{conversationSearch.exit\}/);
  assert.match(contacts, /search=\$\{searchScopeActive \? conversationSearch.query : search\}/);
  assert.match(contacts, /onSearchChange=\$\{searchScopeActive \? conversationSearch.changeQuery : handleSearchChange\}/);
  assert.match(contacts, /requestAnimationFrame\(\(\) => jumpToMessage\(messageId\)\)/);
  assert.match(contacts, /selected && !searchPanelVisible/);
  assert.match(contacts, /!selected \|\| searchPanelVisible/);
  assert.match(contacts, /setSidebarHidden\(false\)/);
});
