/* Pure logic of the Sandbox screen. Run: node --test tests/sandbox-logic.test.cjs */
const {test} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const load = () => import(pathToFileURL(
    path.join(__dirname, '../web/static/js/utils/sandboxLogic.js')).href);

test('text payload has the GOWA webhook shape', async () => {
    const {buildTextPayload} = await load();
    const p = buildTextPayload('55 11 99999-9999', 'Ana', 'ID1', 'Oi', 'Q1');
    assert.equal(p.id, 'ID1');
    assert.equal(p.chat_id, '5511999999999@s.whatsapp.net');
    assert.equal(p.from, p.chat_id);
    assert.equal(p.is_from_me, false);
    assert.equal(p.body, 'Oi');
    assert.equal(p.from_name, 'Ana');
    assert.equal(p.replied_id, 'Q1');
});

test('media payload carries the uploaded path under the media key', async () => {
    const {buildMediaPayload} = await load();
    const up = {path: 'statics/media/1-a.pdf', mimetype: 'application/pdf', file_name: 'proposta.pdf'};
    const p = buildMediaPayload('5511999999999', 'Ana', 'ID2', 'document', up);
    assert.deepEqual(p.document, {path: up.path, mimetype: up.mimetype, file_name: 'proposta.pdf'});
    assert.equal(p.body, undefined);
});

test('message ids are unique upper-case hex', async () => {
    const {newWaMessageId} = await load();
    const a = newWaMessageId(), b = newWaMessageId();
    assert.match(a, /^[0-9A-F]{32}$/);
    assert.notEqual(a, b);
});

test('business messages are appended once', async () => {
    const {applySandboxEvent} = await load();
    const ev = {kind: 'message', msg_id: 'B1', text: 'Olá', ts: 1};
    const t1 = applySandboxEvent([], ev);
    assert.equal(t1.length, 1);
    assert.equal(t1[0].fromBusiness, true);
    assert.equal(applySandboxEvent(t1, ev).length, 1);
});

test('a read receipt turns earlier customer messages blue', async () => {
    const {applySandboxEvent} = await load();
    const thread = [
        {msg_id: 'C1', fromBusiness: false, status: 'sent'},
        {msg_id: 'C2', fromBusiness: false, status: 'sent'},
        {msg_id: 'C3', fromBusiness: false, status: 'sending'},
    ];
    const t = applySandboxEvent(thread, {kind: 'read', msg_ids: ['C2']});
    assert.deepEqual(t.map(m => m.status), ['read', 'read', 'sending']);
});

test('reaction and revoke from the business', async () => {
    const {applySandboxEvent} = await load();
    let t = [{msg_id: 'C1', fromBusiness: false}];
    t = applySandboxEvent(t, {kind: 'reaction', msg_id: 'C1', emoji: '👍'});
    assert.equal(t[0].theirReaction, '👍');
    t = applySandboxEvent(t, {kind: 'revoke', msg_id: 'C1'});
    assert.equal(t[0].revoked, true);
});

test('history maps roles and reactions to the customer side', async () => {
    const {historyToThread} = await load();
    const t = historyToThread([
        {role: 'user', content: 'Oi', msg_id: 'C1', status: 'delivered', reactions: {'❤️': ['business']}},
        {role: 'assistant', content: 'Olá', msg_id: 'B1', reactions: {'👍': ['me']}},
    ]);
    assert.equal(t[0].fromBusiness, false);
    assert.equal(t[0].status, 'delivered');
    assert.equal(t[0].theirReaction, '❤️');
    assert.equal(t[1].fromBusiness, true);
    assert.equal(t[1].myReaction, '👍');
});
