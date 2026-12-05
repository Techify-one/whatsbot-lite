const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync, existsSync } = require('node:fs');
const { resolve, dirname } = require('node:path');
const load = () => import('../web/static/js/components/intents-standard/state.js');
const definitions = [
  { id: 'agenda', name: 'Reunião', description: 'Agendar', enabled: true, action_type: 'tool', tools: ['calendar'], policy: 'owner_approval' },
  { id: 'menu', name: 'Cardápio', enabled: false, action_type: 'text', response_text: 'Por favor escolha um prato', policy: 'automatic' },
];

test('filter, sort, pagination and editor deep link round-trip; defaults stay out of the URL', async () => {
  const { PATH, readState, urlFor } = await load();
  assert.equal(urlFor(readState('')), PATH);
  const state = { ...readState(''), q: 'reunião?', situacao: 'ativas', tipo: 'tool', inicio: 'owner_approval', sort: 'name', dir: 'asc', pagina: 2, tamanho: 50, intent: 'agenda' };
  const link = new URL(urlFor(state), 'https://example.test');
  assert.equal(link.pathname, PATH + '/agenda/edit');
  assert.equal(link.searchParams.has('intent'), false);
  assert.deepEqual(readState(link.search, link.pathname), state);
  assert.equal(urlFor({ ...state, intent: 'novo' }).split('?')[0], PATH + '/novo/edit');
  assert.equal(urlFor({ ...state, intent: '' }).split('?')[0], PATH);
  assert.deepEqual(readState('?vista=constructor&tamanho=500&pagina=-4&dir=asc'), readState(''));
});

test('sorting follows descending, ascending and off; sort precedes pagination', async () => {
  const { nextSort, pageRows, readState } = await load();
  const base = { ...readState(''), pagina: 4, tamanho: 1 };
  const descending = { ...base, ...nextSort(base, 'name') };
  const ascending = { ...descending, ...nextSort(descending, 'name') };
  const off = { ...ascending, ...nextSort(ascending, 'name') };
  const columns = [{ key: 'name', sort: true }];
  assert.equal(descending.pagina, 1);
  assert.equal(pageRows(definitions, columns, descending).rows[0].id, 'agenda');
  assert.equal(pageRows(definitions, columns, ascending).rows[0].id, 'menu');
  assert.equal(pageRows(definitions, columns, off).rows[0].id, 'agenda');
  assert.equal(pageRows(definitions, columns, { ...off, pagina: 50 }).page, 2);
});

test('search ignores accents and applies only filters for the active view', async () => {
  const { filterRows, readState, decisionStatus } = await load();
  const find = state => filterRows(definitions, { ...readState(''), ...state }, [{ name: 'calendar', label: 'Calendário' }]).map(x => x.id);
  assert.deepEqual(find({ q: 'CARDAPIO' }), ['menu']);
  assert.deepEqual(find({ q: 'calendario', tipo: 'tool', situacao: 'ativas', inicio: 'owner_approval' }), ['agenda']);
  assert.deepEqual(find({ q: 'reuniao', situacao: 'inativas' }), []);
  const entry = { event: 'classification', details: { intent_id: 'agenda' } };
  assert.equal(decisionStatus(entry), 'reconhecida');
  assert.deepEqual(filterRows([entry], { vista: 'decisions', q: 'reuniao', tipo: 'text' }, [], { agenda: 'Reunião' }), [entry]);
});

test('uncertain operations never offer retry/approve; terminal tasks have no controls', async () => {
  const { allowedTaskActions } = await load();
  assert.deepEqual(allowedTaskActions({ status: 'paused', payload: { outcome_unknown: true } }), ['transfer', 'cancel']);
  assert.deepEqual(allowedTaskActions({ status: 'completed' }), []);
  assert.deepEqual(allowedTaskActions({ status: 'waiting_owner' }), ['approve', 'pause', 'transfer', 'cancel']);
  assert.deepEqual(allowedTaskActions({ status: 'paused' }), ['approve', 'transfer', 'cancel']);
});

test('editing sends only changed values and date formatting includes year and time', async () => {
  const { listEditPayload, formatDate } = await load();
  const before = { ...definitions[0], attachments: [{ id: 'a', name: 'Menu' }] };
  assert.deepEqual(listEditPayload({ ...before, name: 'Consulta', attachments: [{ ...before.attachments[0] }] }, before), { name: 'Consulta' });
  const value = new Date(2026, 10, 30, 14, 5).getTime() / 1000;
  assert.equal(formatDate(value), '30/11/2026 14:05');
  assert.equal(formatDate(0), '—');
});

test('comparison route loads separately and its modules resolve without dependencies', () => {
  const root = resolve(__dirname, '..');
  const source = path => readFileSync(resolve(root, path), 'utf8');
  const app = source('web/static/js/app.js');
  assert.match(app, /'\/intents': 'intents',/);
  assert.match(app, /import\('\.\/components\/intents-standard\/Screen\.js'\)/);
  assert.match(source('web/index.html'), /href="\/static\/css\/intents-standard\.css"/);
  const imports = JSON.parse(source('web/index.html').match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;
  for (const name of ['Activity', 'Editor', 'Screen', 'Table', 'state', 'parts']) {
    const file = `web/static/js/components/intents-standard/${name}.js`;
    for (const [, specifier] of source(file).matchAll(/from\s+['"]([^'"]+)['"]/g)) {
      if (specifier.startsWith('.')) assert.ok(existsSync(resolve(root, dirname(file), specifier)), specifier);
      else assert.ok(imports[specifier], specifier);
    }
  }
});
