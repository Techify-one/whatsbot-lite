// Code-only UI contracts: no browser, network, DOM driver or screenshot.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync,existsSync}=require('node:fs');
const {resolve,dirname}=require('node:path');
const root=resolve(__dirname,'..');
const source=path=>readFileSync(resolve(root,path),'utf8');

test('intent list uses a stable NetOps DataTable rather than a raw table',()=>{
 const screen=source('web/static/js/components/IntentsManager.js');
 assert.match(screen,/<\$\{DataTable\} tableId="intents-netops"/);
 assert.doesNotMatch(screen,/<table[\s>]/);
 for(const key of ['name','action_type','action','enabled','policy','scope','timeout_seconds'])assert.ok(screen.includes("key:'"+key+"'"));
 assert.match(screen,/label:'Intenção',hideable:false/);
 assert.match(screen,/aria-label="Buscar intenções"/);
});
test('intention controls are independent, Techify-only and use the global config save',()=>{
 const screen=source('web/static/js/components/IntentSettings.js');const panel=source('web/static/js/components/ConfigPanel.js');
 assert.match(screen,/Ativar detecção de intenções/);assert.match(screen,/type="checkbox" checked=\$\{!!enabled\}/);
 assert.doesNotMatch(screen,/changeProvider|providerDrafts|Chave da API legada|intent-mode|Salvar intenções|Salvar configuração|method:'PUT'/);
 assert.match(panel,/intent_detection_enabled: intentDetection/);assert.match(panel,/intent_classifier: \{ \.\.\.intentClassifier, provider: 'techify_decisions' \}/);
 assert.ok(panel.indexOf('id="audio-transcription"')<panel.indexOf('id="intent-model"'));
 assert.ok(panel.indexOf('id="intent-model"')<panel.indexOf('id="download-midia"'));
 assert.match(panel,/Ações por intenção/);assert.match(panel,/href="\/intents"/);assert.match(screen,/summary>Avançado/);
});
test('table uses original NetOps layout, stripes, action column and column menu',()=>{
 const component=source('web/static/js/components/DataTable.js');const css=source('web/static/css/custom.css');
 assert.match(css,/tbody tr:nth-child\(even\)/);assert.match(css,/html\.dark \.rt-wrap/);
 assert.match(css,/td.actions \{ position: sticky; right: 0/);
 for(const text of ['onDragStart','onDrop','onPointerDown','onDblClick','useLayoutEffect','setMeasured','const fixed = !pending','rt-fill-col'])assert.ok(component.includes(text),text);
 const menu=component.slice(component.indexOf('function ColumnMenu'),component.indexOf('export function DataTable'));
 assert.doesNotMatch(menu,/<button|onMove|onReset|rt-menu-move/);assert.match(menu,/type="checkbox"/);
 assert.match(component,/history\.replaceState\(window\.history\.state/);
});
test('new components only import vendored or existing relative modules',()=>{
 const importMap=JSON.parse(source('web/index.html').match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;
 for(const path of ['web/static/js/components/DataTable.js','web/static/js/components/IntentSettings.js','web/static/js/components/IntentEditor.js','web/static/js/components/IntentAttachments.js','web/static/js/components/MentionTextarea.js','web/static/js/utils/tableLayout.js']){
  for(const [,specifier] of source(path).matchAll(/from\s+['"]([^'"]+)['"]/g)){
   if(specifier.startsWith('.'))assert.ok(existsSync(resolve(dirname(resolve(root,path)),specifier)),specifier);
   else assert.ok(importMap[specifier],specifier+' must be vendored');
  }
 }
});

test('resize, auto-fit and drag implementations match installed NetOps source', {skip:!existsSync('/opt/netops/scripts/engine/ui/static/js/table.js')},()=>{
 const original=readFileSync('/opt/netops/scripts/engine/ui/static/js/table.js','utf8');
 const copy=source('web/static/js/components/DataTable.js');
 for(const [start,end] of [['  const startResize =','  // Duplo clique'],['  const autoFit =','  const fullOrder'],['  const onDragStart =','  const onDragEnd =']]){
  assert.equal(copy.slice(copy.indexOf(start),copy.indexOf(end,copy.indexOf(start))),original.slice(original.indexOf(start),original.indexOf(end,original.indexOf(start))),start);
 }
});

test('intent page has one title with no redundant introduction or summary banners',()=>{
 const screen=source('web/static/js/components/IntentsManager.js');const app=source('web/static/js/app.js');
 assert.equal((screen.match(/<h1>/g) || []).length,1);
 for(const text of ['Suas intenções','Atendimento por intenções','No modo assistido, a IA permanece silenciosa','Configure o modelo de decisão no Painel.'])assert.ok(!screen.includes(text),text);
 assert.match(screen,/class="intents-page-header"/);assert.match(screen,/class="intents-table"/);
 assert.doesNotMatch(app,/<\$\{PageHeader\} title="Intenções"/);
});
test('editor keeps essentials visible, stacks fields and only hides advanced options',()=>{
 const screen=source('web/static/js/components/IntentEditor.js');const css=source('web/static/css/custom.css');
 assert.match(screen,/class="ie-body"/);assert.match(screen,/footer class="ie-footer"/);
 assert.match(screen,/section class="ie-essential" aria-label="Permissões e início"/);
 assert.match(screen,/section class="ie-essential" aria-label="Encerramento"/);
 assert.equal((screen.match(/<details /g)||[]).length,1);
 assert.ok(screen.indexOf('Quando a tarefa está concluída?')<screen.indexOf('<details '));
 assert.ok(screen.indexOf('Quando cancelar ou passar para uma pessoa?')<screen.indexOf('<details '));
 assert.ok(screen.indexOf('Nome na lista (opcional)')<screen.indexOf('O que a pessoa pede?'));
 assert.match(css,/\.ie-main-grid \{ display: grid; grid-template-columns: minmax\(0, 1fr\)/);
 assert.match(css,/\.ie-options-grid \{ display: grid; grid-template-columns: minmax\(0,1fr\)/);
 assert.match(screen,/Opções avançadas/);assert.doesNotMatch(screen,/<details[^>]* open/);
 assert.match(screen,/Cancelar<\/button>/);assert.match(screen,/Salvar intenção/);assert.match(screen,/disabled=\$\{busy\} onClick=\$\{onCancel\}/);
 assert.doesNotMatch(screen,/Concluiu\? A IA volta ao silêncio|intent-editor-columns/);
 assert.match(css,/\.ie-body \{ overflow-y: auto; min-height: 0/);
 assert.match(css,/\.ie-footer \{ flex-shrink: 0/);assert.match(css,/\.intent-modal \{ display: flex; flex-direction: column/);
 assert.match(screen,/aria-modal="true"/);assert.match(screen,/e.key==='Escape'/);assert.match(screen,/busyRef.current/);
});

test('editor excludes programmer-only and uncertain-classification settings',()=>{
 const screen=source('web/static/js/components/IntentEditor.js');
 assert.doesNotMatch(screen,/Classificação incerta|Capacidades necessárias|Parâmetros fixos|setParameters|JSON\.parse/);
 assert.match(screen,/não faz nada e não solicita aprovação/);
});

test('editor offers named attachments that are cited in the instructions',()=>{
 const editor=source('web/static/js/components/IntentEditor.js');const block=source('web/static/js/components/IntentAttachments.js');const css=source('web/static/css/custom.css');
 assert.match(editor,/<\$\{IntentAttachments\} items=\$\{draft\.attachments/);
 assert.match(block,/Arquivos para enviar/);assert.match(block,/Citar com @/);assert.match(block,/type="file" multiple/);
 assert.match(block,/'\/api\/intents\/files'/);assert.match(block,/authHeaders\(\)/);
 assert.match(block,/class="wa-field ie-input"/);assert.doesNotMatch(block,/bg-white|text-gray-/);
 assert.match(css,/\.ia-item \{/);
});

test('instructions use the @ mention field with a keyboard-driven list',()=>{
 const editor=source('web/static/js/components/IntentEditor.js');const field=source('web/static/js/components/MentionTextarea.js');const css=source('web/static/css/custom.css');
 assert.equal((editor.match(/<\$\{MentionTextarea\}/g)||[]).length,2);
 assert.match(editor,/Digite @ para citar um arquivo anexado/);assert.match(editor,/renameMentions/);
 assert.match(editor,/e\.key==='Escape' && !e\.defaultPrevented/);
 for(const key of ['ArrowDown','ArrowUp','Enter','Tab','Escape'])assert.ok(field.includes("'"+key+"'"),key);
 assert.match(field,/role="listbox"/);assert.match(field,/role="option"/);assert.match(field,/aria-activedescendant/);
 assert.match(field,/onMouseDown=\$\{e => \{ e\.preventDefault\(\)/);
 assert.match(css,/\.mt-popup \{/);assert.match(css,/\.mt-mark \{/);assert.doesNotMatch(field,/bg-white|text-gray-/);
});
