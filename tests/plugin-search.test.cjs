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

test('default search looks at the title only (name, or id when there is no name)', async () => {
  const { filterPlugins } = await load();
  assert.deepEqual(filterPlugins(plugins, 'AGENDAMENTO'), [plugins[0]]);
  assert.deepEqual(filterPlugins(plugins, 'assinatura'), [plugins[1]]);
  assert.deepEqual(filterPlugins(plugins, 'invalido'), [plugins[2]]);   // sem nome: cai no id
  // Texto que só existe na descrição, autor, versão ou dependência NÃO acha nada por padrão.
  for (const query of ['agenda retornos', 'notificacao', 'websocket', 'equipe exemplo', '1.8.0', 'httpx', 'assina respostas']) {
    assert.deepEqual(filterPlugins(plugins, query), [], query);
  }
});

test('with the description switch on, short and full descriptions are searched too (accent/case-insensitive)', async () => {
  const { filterPlugins } = await load();
  const on = { includeDescription: true };
  for (const query of ['agenda retornos', 'NOTIFICACAO', 'notificação privada', 'websocket']) {
    assert.deepEqual(filterPlugins(plugins, query, on), [plugins[0]], query);
  }
  assert.deepEqual(filterPlugins(plugins, 'assina respostas', on), [plugins[1]]);
  // Autor, versão e dependência continuam fora da pesquisa mesmo com a descrição ligada.
  for (const query of ['equipe exemplo', '1.8.0', 'httpx']) assert.deepEqual(filterPlugins(plugins, query, on), [], query);
});

test('all words must match in any order; with description on they may span title and description', async () => {
  const { filterPlugins } = await load();
  assert.deepEqual(filterPlugins(plugins, '  RETORNO\tagendamento  '), [plugins[0]]);
  assert.deepEqual(filterPlugins(plugins, 'retorno inexistente'), []);
  assert.deepEqual(filterPlugins(plugins, 'retorno privada'), []);
  assert.deepEqual(filterPlugins(plugins, 'retorno PRIVADA', { includeDescription: true }), [plugins[0]]);
});

test('highlight marks every occurrence, ignores accents/case and returns ranges on the ORIGINAL text', async () => {
  const { searchTerms, matchRanges, highlightParts } = await load();
  const terms = searchTerms('notificacao WEBSOCKET');
  const text = 'Notificação privada via WebSocket e outra notificação';
  assert.deepEqual(highlightParts(text, terms).filter(p => p.hit).map(p => p.text),
    ['Notificação', 'WebSocket', 'notificação']);
  assert.equal(highlightParts(text, terms).map(p => p.text).join(''), text);
  assert.deepEqual(matchRanges('abc', []), []);
  assert.deepEqual(highlightParts('sem acerto', searchTerms('zzz')), [{ text: 'sem acerto', hit: false }]);
  assert.deepEqual(highlightParts('', searchTerms('a')), []);
  // Termos que se sobrepõem viram UM trecho só (nada de <mark> aninhado).
  assert.deepEqual(highlightParts('retorno', searchTerms('retor torno')).filter(p => p.hit).map(p => p.text), ['retorno']);
});

test('excerpt keeps the first hit visible in a long description and descriptionToShow picks a text that contains it', async () => {
  const { searchTerms, excerptAround, descriptionToShow, matchRanges } = await load();
  const long = `${'palavra '.repeat(60)}alvo final aqui`;
  const terms = searchTerms('alvo');
  const cut = excerptAround(long, terms);
  assert.ok(cut.length < long.length && cut.startsWith('…') && /alvo/.test(cut));
  assert.equal(excerptAround('curto alvo', terms), 'curto alvo');
  const p = { id: 'x', short_description: 'Resumo sem o termo', description: 'Descrição completa com alvo dentro' };
  assert.equal(descriptionToShow(p, terms, true), p.description);
  assert.equal(descriptionToShow(p, terms, false), p.short_description);
  assert.equal(descriptionToShow(p, [], true), p.short_description);
  assert.ok(matchRanges(descriptionToShow(p, terms, true), terms).length);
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
  const search = await load();
  const states = [], effects = [];
  let cursor = 0, mounted = false, calls = 0;
  const source = fs.readFileSync(path.join(root, 'web/static/js/components/PluginsManager.js'), 'utf8')
    .replace(/^import .*;\r?\n/gm, '')
    .replace('export function PluginsManager', 'function PluginsManager')
    .replace(/^export default PluginsManager;?\s*$/m, '');
  const context = {
    h: (type, props, ...children) => (typeof type === 'function' && type.name === 'Highlight'
      ? type(props || {}) : { type, props: props || {}, children }),
    htm, ...search,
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

test('manager filters by title, shows the description switch off by default, highlights and makes no extra requests', async () => {
  const harness = await managerHarness(plugins);
  let tree = harness.render();
  const input = nodes(tree).find(n => n.props.type === 'search');
  assert.equal(input.props['aria-label'], 'Pesquisar plugins');
  const toggle = nodes(tree).find(n => n.props.role === 'switch');
  assert.equal(toggle.props.checked, false);
  assert.equal(nodes(tree).filter(n => n.props.class === 'plug-card').length, 3);
  // Texto só da descrição: nada, enquanto o switch está desligado.
  input.props.onInput({ target: { value: 'NOTIFICACAO' } });
  tree = harness.render();
  assert.equal(nodes(tree).filter(n => n.props.class === 'plug-card').length, 0);
  // Ligando o switch a descrição entra na pesquisa e o trecho vem marcado.
  nodes(tree).find(n => n.props.role === 'switch').props.onChange({ target: { checked: true } });
  tree = harness.render();
  assert.equal(nodes(tree).filter(n => n.props.class === 'plug-card').length, 1);
  assert.match(text(nodes(tree).find(n => n.props.role === 'status')), /1 de 3 plugins/);
  const marks = nodes(tree).filter(n => n.type === 'mark').map(text);
  assert.deepEqual(marks, ['Notificação']);
  // Pesquisa pelo título marca o título.
  nodes(tree).find(n => n.props.type === 'search').props.onInput({ target: { value: 'agendamento' } });
  tree = harness.render();
  assert.deepEqual(nodes(tree).filter(n => n.props.class === 'plug-name').flatMap(n => nodes(n)).filter(n => n.type === 'mark').map(text), ['Agendamento']);
  nodes(tree).find(n => n.type === 'button' && text(n) === 'Limpar pesquisa').props.onClick();
  tree = harness.render();
  assert.equal(nodes(tree).find(n => n.props.type === 'search').props.value, '');
  assert.equal(nodes(tree).filter(n => n.props.class === 'plug-card').length, 3);
  assert.equal(nodes(tree).filter(n => n.type === 'mark').length, 0);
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
