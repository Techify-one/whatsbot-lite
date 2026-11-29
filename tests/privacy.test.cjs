const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../web/static/js/utils/privacy.js'), 'utf8');
const loaded = import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

const P = (name, phone) => ({ name, phone });

test('default shows everything exactly like before', async () => {
  const { contactLabels, privacyFromConfig } = await loaded;
  assert.deepEqual(privacyFromConfig({}), { name: 'full', phone: 'full' });
  assert.deepEqual(privacyFromConfig({ privacy_name_display: 'x', privacy_phone_display: 1 }), { name: 'full', phone: 'full' });
  const l = contactLabels('~Maria Souza', '5585912345678');
  assert.equal(l.title, 'Maria Souza');
  assert.equal(l.subtitle, '5585912345678');
  assert.equal(contactLabels('', '5585912345678').title, '5585912345678');
});

test('name modes: full, first name, hidden', async () => {
  const { contactLabels } = await loaded;
  assert.equal(contactLabels('Maria Souza Lima', '5585912345678', P('first', 'full')).title, 'Maria');
  const hidden = contactLabels('Maria Souza', '5585912345678', P('hidden', 'full'));
  assert.equal(hidden.title, '5585912345678');
  assert.equal(hidden.subtitle, '');
  assert.equal(hidden.nameShown, false);
});

test('phone modes: last 4 and hidden, in title and subtitle', async () => {
  const { contactLabels, maskPhone } = await loaded;
  assert.equal(maskPhone('5585912345678', 'last4'), '•••• 5678');
  assert.equal(maskPhone('5585912345678', 'hidden'), '');
  assert.equal(contactLabels('Maria', '5585912345678', P('full', 'last4')).subtitle, '•••• 5678');
  assert.equal(contactLabels('', '5585912345678', P('full', 'last4')).title, '•••• 5678');
  assert.equal(contactLabels('Maria', '5585912345678', P('full', 'hidden')).subtitle, '');
  assert.equal(contactLabels('', '5585912345678', P('full', 'hidden')).title, 'Contato oculto');
  assert.equal(contactLabels('Maria', '5585912345678', P('hidden', 'hidden')).title, 'Contato oculto');
});

test('a name that is really a number follows the number setting', async () => {
  const { contactLabels, memberLabel } = await loaded;
  const l = contactLabels('+55 85 91234-5678', '5585912345678', P('full', 'last4'));
  assert.equal(l.title, '•••• 5678');
  assert.equal(l.subtitle, '');
  assert.equal(memberLabel('5585912345678', '', P('full', 'hidden')), 'Participante');
  assert.equal(memberLabel('João Pedro', '', P('first', 'full')), 'João');
});

test('groups keep their name unless names are hidden; id digits follow the number setting', async () => {
  const { groupTitle } = await loaded;
  assert.equal(groupTitle('Equipe Vendas', '120363000000000000', P('first', 'hidden')), 'Equipe Vendas');
  assert.equal(groupTitle('Equipe Vendas', '120363000000000000', P('hidden', 'full')), 'Grupo');
  assert.equal(groupTitle('', '120363000000001234', P('full', 'last4')), '•••• 1234');
  assert.equal(groupTitle('', '120363000000001234', P('full', 'hidden')), 'Grupo');
});
