const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const read=name=>fs.readFileSync('web/static/js/components/contacts/'+name,'utf8');

test('temporary intent badge is distinct, accessible and theme aware',()=>{
 const source=read('IntentAiBadge.js');
 assert.match(source,/if \(!contact\?\.intent_ai_active\) return null/);
 assert.match(source,/IA temporária/);
 assert.match(source,/intent_ai_name/);
 assert.match(source,/aria-label/);
 assert.match(source,/text-wa-teal bg-wa-teal\/10/);
 assert.match(source,/<svg/);
});
test('list and conversation header both display temporary activation',()=>{
 assert.match(read('ContactList.js'),/c\.intent_ai_active[\s\S]*?<\$\{IntentAiBadge\} contact=\$\{c\}/);
 assert.match(read('ContactDetail.js'),/!sandbox && html`<\$\{IntentAiBadge\} contact=\$\{contact\}/);
});
test('websocket merges temporary state without clearing manual AI preference',()=>{
 const source=read('Contacts.js');
 for(const field of ['intent_ai_active','intent_ai_name','intent_ai_task_id'])assert.ok(source.includes(field));
 assert.match(source,/hasOwnProperty\.call\(contactAiToggled, key\)/);
 assert.match(source,/\.\.\.prev, \.\.\.fields/);
});
test('lifecycle notices are internal, persisted-window compatible and theme aware',()=>{
 const detail=read('ContactDetail.js');
 const notice=detail.slice(detail.indexOf('if (isSystemNotice)'),detail.indexOf('if (isSystem)'));
 assert.match(notice,/data-mid=\$\{m\._id\}/);
 assert.match(notice,/bg-wa-panel text-wa-text border border-wa-border/);
 assert.match(read('Contacts.js'),/message\.role === 'system_notice'.*return;/);
});
