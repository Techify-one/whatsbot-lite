const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..');
const load = () => import(pathToFileURL(path.join(root, 'web/static/js/utils/pluginSearch.js')).href);
const plugins = [
  { id: 'retorno', name: 'Agendamento de Retorno', short_description: 'Agenda retornos', description: 'Notificação privada via WebSocket', author: 'Equipe Exemplo', version: '1.8.0', dependencies: ['httpx'], loaded: true },
  { id: 'assinatura', name: 'Assinatura', description: 'Assina respostas', enabled: false },
  { id: 'invalido', error: 'Manifest inválido' },
];

test('plugins page uses full available width and keeps its responsive grid', () => {
  const app = fs.readFileSync(path.join(root, 'web/static/js/app.js'), 'utf8');
  const wrapper = app.match(/tab === 'plugins'\s*\? html`<div class="([^"]+)"/);
  assert.ok(wrapper, 'Plugins page wrapper must exist');
  assert.doesNotMatch(wrapper[1], /max-w-|mx-auto/);
  assert.match(wrapper[1], /page-wrap/);
  const css = fs.readFileSync(path.join(root, 'web/static/css/custom.css'), 'utf8');
  assert.match(css, /\.plug-grid\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(css, /@media \(min-width: 768px\)\s*\{\s*\.plug-grid\s*\{[^}]*repeat\(2, minmax\(0, 1fr\)\)/);
});

test('empty and whitespace search preserve original list and ordering', async () => {
  const { filterPlugins } = await load();
  for (const query of ['', '   ', '\t\n', null]) assert.equal(filterPlugins(plugins, query), plugins);
});

test('search covers every public metadata field, ignoring accents and case', async () => {
  const { filterPlugins } = await load();
  for (const query of ['retorno', 'AGENDAMENTO', 'agenda retornos', 'notificacao', 'websocket', 'equipe exemplo', '1.8.0', 'HTTPX', 'notificação']) {
    assert.deepEqual(filterPlugins(plugins, query), [plugins[0]], query);
  }
});

test('all words must match, including across fields and in any order', async () => {
  const { filterPlugins } = await load();
  assert.deepEqual(filterPlugins(plugins, '  HTTPX\tretorno\nPRIVADA  '), [plugins[0]]);
  assert.deepEqual(filterPlugins(plugins, 'retorno inexistente'), []);
});

test('handles invalid manifests, missing fields and disabled plugins without mutation', async () => {
  const { filterPlugins } = await load();
  const before = JSON.stringify(plugins);
  assert.deepEqual(filterPlugins(plugins, 'invalido'), [plugins[2]]);
  assert.deepEqual(filterPlugins(plugins, 'assina'), [plugins[1]]);
  assert.deepEqual(filterPlugins([], 'qualquer'), []);
  assert.deepEqual(filterPlugins([{ id: 'minimal', dependencies: null }], 'nada'), []);
  assert.deepEqual(filterPlugins(plugins, 'undefined'), []);
  assert.equal(JSON.stringify(plugins), before);
});

// Render the real HTM templates as virtual nodes, with a small hook/fetch harness.
// No backend, database, browser or third-party test dependency is needed.
async function managerHarness(items) {
  const { default: htm } = await import(pathToFileURL(path.join(root, 'web/static/vendor/htm.min.js')).href);
  const { filterPlugins } = await load();
  const states = [], effects = [];
  let cursor = 0, mounted = false, calls = 0;
  const source = fs.readFileSync(path.join(root, 'web/static/js/components/PluginsManager.js'), 'utf8')
    .replace(/^import .*;\r?\n/gm, '')
    .replace('export function PluginsManager', 'function PluginsManager')
    .replace(/^export default PluginsManager;?\s*$/m, '');
  const context = {
    h: (type, props, ...children) => ({ type, props: props || {}, children }), htm, filterPlugins,
    useState(initial) {
      const index = cursor++;
      if (!(index in states)) states[index] = initial;
      return [states[index], value => { states[index] = typeof value === 'function' ? value(states[index]) : value; }];
    },
    useRef: () => ({ current: null }),
    useEffect: effect => { if (!mounted) effects.push(effect); },
    useDeepLink: () => () => {}, authHeaders: () => ({}), handleUnauthorized() {},
    PluginSettingsForm() {}, PluginScreen() {},
    fetch: async url => {
      calls++;
      assert.equal(url, '/api/plugins');
      return { status: 200, json: async () => ({ ok: true, data: { plugins: items, whatsbot_api_version: '1.0.0' } }) };
    },
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  const render = () => { cursor = 0; return context.PluginsManager({}); };
  render();
  mounted = true;
  effects.forEach(effect => effect());
  await new Promise(resolve => setImmediate(resolve));
  return { render, calls: () => calls };
}
function nodes(tree) {
  if (tree == null || typeof tree !== 'object') return [];
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  return [tree, ...tree.children.flatMap(nodes)];
}
function text(tree) {
  if (tree == null || tree === false) return '';
  if (Array.isArray(tree)) return tree.map(text).join('');
  if (typeof tree === 'object') return tree.children.map(text).join('');
  return String(tree);
}

test('manager filters cards, announces count, clears search and makes no extra requests', async () => {
  const harness = await managerHarness(plugins);
  let tree = harness.render();
  const input = nodes(tree).find(n => n.props.type === 'search');
  assert.equal(input.props['aria-label'], 'Pesquisar plugins');
  assert.equal(nodes(tree).filter(n => n.props.class === 'plug-card').length, 3);
  input.props.onInput({ target: { value: 'NOTIFICACAO HTTPX' } });
  tree = harness.render();
  assert.equal(nodes(tree).filter(n => n.props.class === 'plug-card').length, 1);
  assert.match(text(nodes(tree).find(n => n.props.role === 'status')), /1 de 3 plugins/);
  nodes(tree).find(n => n.type === 'button' && text(n) === 'Limpar pesquisa').props.onClick();
  tree = harness.render();
  assert.equal(nodes(tree).find(n => n.props.type === 'search').props.value, '');
  assert.equal(nodes(tree).filter(n => n.props.class === 'plug-card').length, 3);
  assert.equal(harness.calls(), 1);
});

test('manager distinguishes no matches from no installed plugins', async () => {
  const harness = await managerHarness(plugins);
  nodes(harness.render()).find(n => n.props.type === 'search').props.onInput({ target: { value: 'zzzz' } });
  const tree = harness.render();
  assert.match(text(tree), /Nenhum plugin encontrado/);
  assert.doesNotMatch(text(tree), /Nenhum plugin instalado/);
  assert.equal(nodes(tree).filter(n => n.props.class === 'plug-card').length, 0);
  const empty = await managerHarness([]);
  assert.match(text(empty.render()), /Nenhum plugin instalado/);
});
