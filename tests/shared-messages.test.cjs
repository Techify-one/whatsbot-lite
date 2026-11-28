const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const load = () => import(pathToFileURL(path.join(__dirname, '../web/static/js/services/sharedMessages.js')).href);

test('historical contact text works with or without a media type', async () => {
  const { sharedContactsOf } = await load();
  const content = '[Contato compartilhado: Carla Corporativo (+55 62 9182-8787)]';
  for (const media_type of [null, 'contact']) {
    assert.deepEqual(sharedContactsOf({ media_type, content }), [
      { name: 'Carla Corporativo', phone: '+55 62 9182-8787', digits: '556291828787' },
    ]);
  }
});

test('contact markers preserve parentheses in names, no-number cards, and captions', async () => {
  const { sharedContactsOf, sharedContactCaption } = await load();
  const content = '[Contato compartilhado: Carla (Trabalho) (+55 11 99999-1234)]\n[Contato compartilhado: Ana]\nFale com elas';
  const cards = sharedContactsOf({ media_type: 'contacts', content });
  assert.equal(cards.length, 2);
  assert.equal(cards[0].name, 'Carla (Trabalho)');
  assert.equal(cards[1].digits, '');
  assert.equal(sharedContactCaption(content), 'Fale com elas');
});

test('phone-only contact is actionable, invalid phone never creates a URL', async () => {
  const { sharedContactsOf } = await load();
  const parse = label => sharedContactsOf({ media_type: 'contact', content: `[Contato compartilhado: ${label}]` })[0];
  assert.equal(parse('+1 202 555 0123').digits, '12025550123');
  assert.equal(parse('Nome (123)').digits, '');
  assert.equal(parse('Nome (javascript:alert(1))').digits, '');
  assert.equal(parse('Nome (1234567890123456789)').digits, '');
});

test('legacy multi-contact names are not split or assigned invented phones', async () => {
  const { sharedContactsOf } = await load();
  assert.deepEqual(sharedContactsOf({ media_type: 'contacts', content: '[Contatos compartilhados (2): Carla, Ana]' }), [
    { name: 'Carla, Ana', phone: '', digits: '', count: 2 },
  ]);
  assert.deepEqual(sharedContactsOf({ content: 'Fale com Carla' }), []);
});

test('locations build real map links and preserve zero and southern coordinates', async () => {
  const { sharedLocationOf } = await load();
  for (const coords of ['0,0', '-16.68,-49.25', '90,180', '-90,-180']) {
    const loc = sharedLocationOf({ media_type: 'location', media_path: `geo:${coords}`, content: '[Localização: Loja]\nRua A' });
    assert.ok(loc);
    assert.equal(new URL(loc.mapsUrl).searchParams.get('q'), coords);
    const embed = new URL(loc.embedUrl);
    assert.equal(embed.origin, 'https://www.openstreetmap.org');
    assert.equal(embed.searchParams.get('marker'), coords);
    assert.equal(loc.description, 'Loja\nRua A');
    assert.equal(loc.live, false);
    assert.ok(embed.searchParams.get('bbox').split(',').every(v => Number.isFinite(Number(v))));
  }
  assert.equal(sharedLocationOf({ media_type: 'live_location', media_path: 'geo:0,1' }).live, true);
});

test('malformed or missing coordinates never turn into a map link', async () => {
  const { sharedLocationOf } = await load();
  for (const media_path of [null, 'geo:,', 'geo: ,1', 'geo:NaN,1', 'geo:Infinity,2', 'geo:0x10,2', 'geo:91,0', 'geo:0,-181', 'geo:1,2,3', 'https://evil.test']) {
    assert.equal(sharedLocationOf({ media_type: 'location', media_path }), null);
  }
  assert.equal(sharedLocationOf({ media_type: 'image', media_path: 'geo:0,0' }), null);
});

test('cards reuse guarded conversation flow and do not embed user-provided map URLs', () => {
  const card = fs.readFileSync(path.join(__dirname, '../web/static/js/components/contacts/SharedMessageCard.js'), 'utf8');
  const detail = fs.readFileSync(path.join(__dirname, '../web/static/js/components/contacts/ContactDetail.js'), 'utf8');
  assert.match(card, /onOpenContact\(card.digits\)/);
  assert.match(card, /card.digits.startsWith\('55'\)/);
  assert.match(card, /src=\$\{location.embedUrl\}/);
  assert.match(card, /Última posição recebida/);
  assert.match(detail, /onOpenContact=\$\{sandbox \? null : onOpenParticipant\}/);
});
