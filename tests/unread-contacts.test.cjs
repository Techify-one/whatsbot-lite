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

test('a conversation opened under the filter stays listed after being read', async () => {
  const { filterUnreadContacts } = await load();
  const contacts = [
    { phone: 'a', unread_count: 0 },
    { phone: 'b', unread_count: 3 },
    { phone: 'c', unread_count: 0 },
  ];
  const kept = new Set(['a']);
  // 'a' was opened (and read) while the filter was on: it stays, in the original order.
  assert.deepEqual(filterUnreadContacts(contacts, true, kept).map(c => c.phone), ['a', 'b']);
  // Marking it unread again keeps it too, and it is not duplicated.
  contacts[0].unread_count = 1;
  assert.deepEqual(filterUnreadContacts(contacts, true, kept).map(c => c.phone), ['a', 'b']);
  // Toggling the filter off and on clears the set: only unread conversations remain.
  contacts[0].unread_count = 0;
  assert.deepEqual(filterUnreadContacts(contacts, true, new Set()).map(c => c.phone), ['b']);
  assert.deepEqual(filterUnreadContacts(contacts, true, null).map(c => c.phone), ['b']);
  // Filter off ignores the set and returns the same list.
  assert.equal(filterUnreadContacts(contacts, false, kept), contacts);
  // A kept phone that is no longer in the list (archived, deleted) is simply absent.
  assert.deepEqual(filterUnreadContacts(contacts, true, new Set(['gone'])).map(c => c.phone), ['b']);
});
