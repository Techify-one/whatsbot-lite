const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../web/static/js/components/contacts/Contacts.js'), 'utf8');
const sortSource = source.match(/const sortContacts = useCallback\(\(list\) => \{([\s\S]*?)\n  \}, \[\]\);/)[1];
const sort = vm.runInNewContext(`(list) => {${sortSource}}`);

test('live reordering preserves contact matches ahead of pinned message matches', () => {
  const rows = [
    { phone: 'message', search_match: 'message', is_pinned: true, last_message_ts: 900 },
    { phone: 'contact', search_match: 'contact', last_message_ts: 100 },
    { phone: 'pinned-contact', search_match: 'contact', is_pinned: true, last_message_ts: 50 },
  ];
  assert.deepEqual(Array.from(sort(rows), row => row.phone), ['pinned-contact', 'contact', 'message']);
  assert.equal(rows[0].phone, 'message', 'sorting does not mutate the original list');
});

test('normal list keeps pinned and recency ordering', () => {
  const rows = [
    { phone: 'old', last_message_ts: 10 },
    { phone: 'new', last_message_ts: 20 },
    { phone: 'pinned', is_pinned: true, last_message_ts: 1 },
  ];
  assert.deepEqual(Array.from(sort(rows), row => row.phone), ['pinned', 'new', 'old']);
});
