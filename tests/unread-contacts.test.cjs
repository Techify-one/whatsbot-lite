const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../web/static/js/utils/unreadContacts.js'), 'utf8');
const load = () => import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

test('unread filter includes customer, AI and mention badges, preserving order', async () => {
  const { filterUnreadContacts } = await load();
  const contacts = [
    { phone: 'read', unread_count: 0 },
    { phone: 'customer', unread_count: 2 },
    { phone: 'ai', unread_ai_count: 1 },
    { phone: 'mention', has_unread_mention: true },
    { phone: 'empty' },
  ];
  assert.deepEqual(filterUnreadContacts(contacts, true).map(c => c.phone), ['customer', 'ai', 'mention']);
  assert.equal(filterUnreadContacts(contacts, false), contacts);
  assert.equal(contacts.length, 5);
});

test('reading and receiving messages updates the filtered result', async () => {
  const { filterUnreadContacts } = await load();
  const contact = { unread_count: 1 };
  assert.equal(filterUnreadContacts([contact], true).length, 1);
  contact.unread_count = 0;
  assert.deepEqual(filterUnreadContacts([contact], true), []);
  contact.unread_ai_count = 1;
  assert.equal(filterUnreadContacts([contact], true).length, 1);
  assert.deepEqual(filterUnreadContacts([], true), []);
});
