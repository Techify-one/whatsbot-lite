/* Imported history documents in the chat. Run: node --test tests/historyMedia.test.cjs */
const {test} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const load = () => import(pathToFileURL(
    path.join(__dirname, '../web/static/js/components/contacts/historyMedia.js')).href);

test('only statics/<root>/private/ is protected', async () => {
    const {isProtectedMedia} = await load();
    assert.equal(isProtectedMedia('statics/media/private/ab.pdf'), true);
    assert.equal(isProtectedMedia('statics/operator/private/ab.bin'), true);
    assert.equal(isProtectedMedia('statics/media/ab.pdf'), false);
    assert.equal(isProtectedMedia('statics/other/private/ab.pdf'), false);
    assert.equal(isProtectedMedia(undefined), false);
});

test('file id matches file_manager._encode_id (url-safe, no padding)', async () => {
    const {protectedFileUrl} = await load();
    // python: base64.urlsafe_b64encode(b"received:private/ee3e.pdf").rstrip(b"=")
    assert.equal(protectedFileUrl('statics/media/private/ee3e.pdf'),
        '/api/files/cmVjZWl2ZWQ6cHJpdmF0ZS9lZTNlLnBkZg/preview');
    assert.equal(protectedFileUrl('statics/operator/private/x.bin', true),
        '/api/files/c2VudDpwcml2YXRlL3guYmlu/preview?download=true');
    assert.equal(protectedFileUrl('statics/media/x.jpg'), '');
});

test('document name: stored name, then the text, then "Documento"', async () => {
    const {documentName} = await import(pathToFileURL(path.join(__dirname, '../web/static/js/utils/documentName.js')).href);
    assert.equal(documentName({media_name: 'Ação.pdf', content: '[Documento recebido: x.pdf]'}), 'Ação.pdf');
    assert.equal(documentName({content: '[Documento enviado: Recibo.docx]\nlegenda'}), 'Recibo.docx');
    assert.equal(documentName({content: '[Documento recebido: documento]'}), 'Documento');
    assert.equal(documentName({content: 'oi'}), 'Documento');
    assert.equal(documentName({content: '[Ana]: [Documento recebido: Nota.pdf]'}), 'Nota.pdf');
});
