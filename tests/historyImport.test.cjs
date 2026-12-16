/* Selection, payload and state of the history import form. Run: node --test tests/historyImport.test.cjs */
const {test} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const modulePath = pathToFileURL(
    path.join(__dirname, '../web/static/js/utils/historyImport.js')).href;
const load = () => import(modulePath);

function withTz(tz, fn) {
    const previous = process.env.TZ;
    process.env.TZ = tz;
    try { return fn(); } finally {
        if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous;
    }
}

test('start is the local midnight of the chosen day, with that day\'s offset', async () => {
    const {localMidnightIso} = await load();
    withTz('America/Sao_Paulo', () => {
        assert.equal(localMidnightIso('2026-11-01'), '2026-11-01T00:00:00-03:00');
    });
    withTz('Asia/Kolkata', () => {
        assert.equal(localMidnightIso('2026-11-01'), '2026-11-01T00:00:00+05:30');
    });
    // Winter vs summer: the offset of the chosen day, not of today.
    withTz('Europe/Lisbon', () => {
        assert.equal(localMidnightIso('2026-01-10'), '2026-01-10T00:00:00+00:00');
        assert.equal(localMidnightIso('2026-07-10'), '2026-07-10T00:00:00+01:00');
    });
    // Old Brazilian DST skipped midnight: first existing instant of that day.
    withTz('America/Sao_Paulo', () => {
        assert.equal(localMidnightIso('2018-11-04'), '2018-11-04T01:00:00-02:00');
    });
});

test('date validation: required, real calendar day, no future', async () => {
    const {validateStartDate} = await load();
    const today = '2026-12-16';
    assert.equal(validateStartDate('2026-12-16', today), '');
    assert.equal(validateStartDate('2020-02-29', today), '');
    assert.match(validateStartDate('', today), /Escolha/);
    assert.match(validateStartDate('2026-12-17', today), /futuro/);
    assert.match(validateStartDate('2026-02-30', today), /inválida/);
    assert.match(validateStartDate('16/12/2026', today), /inválida/);
});

test('payload: every media flag defaults to a strict false', async () => {
    const {buildPayload} = await load();
    const body = withTz('America/Sao_Paulo', () => buildPayload({day: '2026-11-01', account: '5511999999999'}));
    assert.deepEqual(body, {
        start_at: '2026-11-01T00:00:00-03:00',
        include_audio: false,
        include_images: false,
        include_documents: false,
        expected_account: '5511999999999',
    });
    const truthy = buildPayload({day: '2026-11-01', audio: 'yes', images: 1, documents: true, account: 'x'});
    assert.equal(truthy.include_audio, false);
    assert.equal(truthy.include_images, false);
    assert.equal(truthy.include_documents, true);
});

test('the eight checkbox combinations', async () => {
    const {selectionLabel, buildPayload} = await load();
    const expected = {
        '000': 'Só mensagens',
        '100': 'Mensagens com áudios',
        '010': 'Mensagens com imagens',
        '001': 'Mensagens com arquivos',
        '110': 'Mensagens com áudios e imagens',
        '101': 'Mensagens com áudios e arquivos',
        '011': 'Mensagens com imagens e arquivos',
        '111': 'Mensagens com áudios, imagens e arquivos',
    };
    for (const [bits, label] of Object.entries(expected)) {
        const sel = {audio: bits[0] === '1', images: bits[1] === '1', documents: bits[2] === '1'};
        assert.equal(selectionLabel(sel), label);
        const body = buildPayload({day: '2026-11-01', account: 'a', ...sel});
        assert.deepEqual(
            [body.include_audio, body.include_images, body.include_documents],
            [sel.audio, sel.images, sel.documents]);
    }
});

test('run state: active, waiting, empty and terminal statuses', async () => {
    const {isActive, displayState, STATE_LABELS} = await load();
    const run = (status, phase = 'reading', counts = {}) => ({run_id: 'r', status, phase, counts, message: ''});
    assert.equal(isActive(null), false);
    assert.equal(isActive(run('running')), true);
    assert.equal(isActive(run('cancelling')), true);
    for (const s of ['completed', 'partial', 'failed', 'cancelled', 'interrupted']) {
        assert.equal(isActive(run(s)), false);
    }
    assert.equal(displayState(null), null);
    assert.equal(displayState(run('running', 'waiting')), 'waiting');
    assert.equal(displayState(run('running', 'media')), 'running');
    assert.equal(displayState(run('completed', 'done', {chats: 4})), 'empty');
    assert.equal(displayState(run('completed', 'done', {inserted: 3})), 'completed');
    assert.equal(displayState(run('completed', 'done', {image: 1})), 'completed');
    for (const s of ['cancelling', 'partial', 'failed', 'cancelled', 'interrupted']) {
        assert.equal(displayState(run(s)), s);
        assert.ok(STATE_LABELS[s]);
    }
});

test('counters: real numbers only, zero rows hidden except the main two', async () => {
    const {countRows, formatBytes} = await load();
    assert.deepEqual(countRows({}), [
        {label: 'Conversas examinadas', value: '0'},
        {label: 'Mensagens adicionadas', value: '0'},
    ]);
    const rows = countRows({chats: 37, inserted: 824, audio: 12, image_failed: 3, document: 8, bytes: 5 * 1024 * 1024});
    assert.deepEqual(rows.map(r => `${r.label}: ${r.value}`), [
        'Conversas examinadas: 37',
        'Mensagens adicionadas: 824',
        'Áudios baixados: 12',
        'Imagens indisponíveis: 3',
        'Documentos baixados: 8',
        'Espaço usado pelos arquivos: 5,0 MB',
    ]);
    assert.equal(formatBytes(512), '512 B');
    assert.equal(formatBytes(1536), '1,5 KB');
    assert.equal(formatBytes(250 * 1024 * 1024), '250 MB');
});
