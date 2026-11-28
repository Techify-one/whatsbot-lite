const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'web/static/js/utils/documentName.js'), 'utf8');
const loaded = import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

test('document download prefers original metadata, including accents', async () => {
  const { documentName } = await loaded;
  assert.equal(documentName({ media_name: 'Orçamento final.pdf', content: '[Documento recebido: outro.pdf]', media_path: 'statics/media/id.pdf' }), 'Orçamento final.pdf');
});
test('older received and sent documents retain their names', async () => {
  const { documentName } = await loaded;
  for (const direction of ['recebido', 'enviado']) {
    assert.equal(documentName({ content: `[Documento ${direction}: contrato.pdf]\nLegenda`, media_path: 'statics/media/id.pdf' }), 'contrato.pdf');
  }
});
test('unnamed documents retain the available filename and extension', async () => {
  const { documentName } = await loaded;
  assert.equal(documentName({ content: '[Documento recebido: documento]', media_path: 'statics/media/id.zip' }), 'id.zip');
  assert.equal(documentName({}), 'Documento');
});
test('conversation link supplies the original name to the browser', () => {
  const detail = fs.readFileSync(path.join(root, 'web/static/js/components/contacts/ContactDetail.js'), 'utf8');
  assert.match(detail, /const docName = documentName\(m\)/);
  assert.match(detail, /href=\$\{docUrl\}\s+download=\$\{docName\}/);
});
