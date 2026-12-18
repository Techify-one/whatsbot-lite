const {test}=require('node:test');
const assert=require('node:assert/strict');
const load=()=>import('../web/static/js/utils/intentsLogic.js');
test('intent defaults require approval, disable execution and deny groups',async()=>{const {newIntent}=await load();const d=newIntent();assert.equal(d.enabled,false);assert.equal(d.allow_groups,false);assert.equal(d.policy,'owner_approval');assert.deepEqual(d.tools,[]);assert.equal(d.ambiguous_policy,'silent');});
test('intent form normalizes arrays and preserves explicit tool restrictions',async()=>{const {newIntent,normalizeIntent}=await load();const d=normalizeIntent({...newIntent(),id:'agendar_reuniao',name:'Agenda',description:'Agendar reunião',positive_examples:'amanhã\n\nhoje',tools:['calendar_create','calendar_create']},'{"calendar_create":{"calendar_id":"work"}}');assert.deepEqual(d.positive_examples,['amanhã','hoje']);assert.deepEqual(d.tools,['calendar_create']);assert.equal(d.tool_parameters.calendar_create.calendar_id,'work');});
test('invalid identifiers, confidence, timeout and JSON fail before save',async()=>{const {newIntent,normalizeIntent}=await load();const good={...newIntent(),id:'agenda',name:'Agenda',description:'Agenda'};for(const patch of [{id:'x/y'},{min_confidence:2},{timeout_seconds:-1},{priority:1.5},{name:''}])assert.throws(()=>normalizeIntent({...good,...patch}));assert.throws(()=>normalizeIntent(good,'bad'));assert.throws(()=>normalizeIntent(good,'[]'));});
test('removed tools remain visible and unavailable rather than silently losing restrictions',async()=>{const {availableTools}=await load();const tools=availableTools([{name:'present',available:true}],['removed']);assert.equal(tools.length,2);assert.equal(tools[1].name,'removed');assert.equal(tools[1].available,false);});
test('Techify decisions model list is fixed and fail-closed without catalog confirmation',async()=>{const {decisionModels,TECHIFY_DECISION_MODELS}=await load();assert.equal(TECHIFY_DECISION_MODELS.length,5);assert.ok(decisionModels(null).every(m=>!m.available));const id=TECHIFY_DECISION_MODELS[0];const result=decisionModels({available:true,models:[{id,name:'Confirmed',available:true,pricing:{input:'official'}},{id:'unknown/model',available:true}]});assert.equal(result.length,5);assert.equal(result[0].available,true);assert.equal(result[0].name,'Confirmed');assert.deepEqual(result[0].pricing,{input:'official'});assert.equal(result[1].pricing,null);assert.ok(result.slice(1).every(m=>!m.available));assert.equal(decisionModels({available:false,models:[{id,available:true}]})[0].available,false);});
test('Techify payload cannot transmit an additional key or arbitrary endpoint',async()=>{const {classifierPayload}=await load();assert.deepEqual(classifierPayload({provider:'techify_decisions',model:'typesafe/jev-1.14',base_url:'https://legacy.example',key_configured:true},'secret',true),{provider:'techify_decisions',model:'typesafe/jev-1.14'});});
test('classifier payload uses explicit detection and never transmits removed modes',async()=>{const {classifierPayload}=await load();const s={provider:'jev',model:'jev-1.14.0',base_url:'https://api.typesafe.ai/v1',enabled:false};assert.deepEqual(classifierPayload({...s,mode:'automatic'}),s);assert.equal(classifierPayload(s,'new-secret').api_key,'new-secret');assert.equal(classifierPayload(s,'',true).clear_api_key,true);assert.equal(s.provider,'jev');});

test('text action clears tool permissions and requires a response',async()=>{const {newIntent,normalizeIntent}=await load();const draft={...newIntent(),id:'endereco',name:'Endereço',description:'Pedir endereço',action_type:'text',response_text:'Rua A, 123',tools:['old'],tool_parameters:{old:{}},required_capabilities:['write']};const result=normalizeIntent(draft);assert.equal(result.response_text,'Rua A, 123');assert.deepEqual(result.tools,[]);assert.deepEqual(result.tool_parameters,{});assert.deepEqual(result.required_capabilities,[]);assert.throws(()=>normalizeIntent({...draft,response_text:' '}));});
test('plugin action requires explicit plugin and preserves selected snapshot',async()=>{const {newIntent,normalizeIntent}=await load();const draft={...newIntent(),id:'agenda',name:'Agenda',description:'Pedir reunião',action_type:'plugin',tools:['agenda_create']};assert.throws(()=>normalizeIntent(draft));const result=normalizeIntent({...draft,action_plugin_id:'agenda'});assert.equal(result.action_plugin_id,'agenda');assert.deepEqual(result.tools,['agenda_create']);});
test('generated identifiers are valid and action summaries distinguish all choices',async()=>{const {intentId,actionLabel}=await load();assert.match(intentId('Pedir endereço, reunião?'),/^[a-z][a-z0-9_]{0,99}$/);assert.equal(actionLabel({action_type:'text'}),'Seguir instruções');assert.equal(actionLabel({action_type:'plugin',action_plugin_id:'agenda'}),'Plugin · agenda');assert.equal(actionLabel({tools:['lookup']},[{name:'lookup',label:'Consultar'}]),'Consultar');});

test('new editor starts with all individuals and automatic execution without enabling groups',async()=>{const {editorIntent}=await load();const draft=editorIntent();assert.equal(draft.allow_all_contacts,true);assert.equal(draft.policy,'automatic');assert.equal(draft.allow_groups,false);assert.equal(draft.enabled,true);assert.equal(draft.action_type,'text');});
test('editor preserves saved contact scope and approval settings',async()=>{const {editorIntent}=await load();const draft=editorIntent({id:'saved',policy:'owner_approval',allow_all_contacts:false,contacts:['5511999999999'],action_type:'tool'});assert.equal(draft.policy,'owner_approval');assert.equal(draft.allow_all_contacts,false);assert.deepEqual(draft.contacts,['5511999999999']);assert.equal(draft.action_type,'tool');});

test('zero duration is accepted and is the new editor default',async()=>{const {editorIntent,normalizeIntent}=await load();assert.equal(editorIntent().timeout_seconds,0);assert.equal(normalizeIntent({...editorIntent(),id:'address',name:'Address',description:'Address',response_text:'Here'}).timeout_seconds,0);});

test('attachments: citations, unique names and validation before save',async()=>{
 const {citedAttachmentNames,uniqueAttachmentName,normalizeAttachments,normalizeIntent,editorIntent,attachmentCitation,formatBytes}=await load();
 assert.deepEqual(citedAttachmentNames('Envie [arquivo: Cardápio] ou [ARQUIVO:cardapio ] e [arquivo: Contrato PDF]'),['Cardápio','Contrato PDF']);
 assert.equal(attachmentCitation(' Menu '),'[arquivo: Menu]');
 assert.equal(uniqueAttachmentName('Menu',[{name:'menú'}]),'Menu 2');
 assert.throws(()=>normalizeAttachments([{id:'a',name:'X'},{id:'b',name:'x'}]));
 assert.throws(()=>normalizeAttachments([{id:'a',name:'  '}]));
 assert.throws(()=>normalizeAttachments(Array.from({length:11},(_,i)=>({id:String(i),name:'n'+i}))));
 const base={...editorIntent(),id:'menu',name:'Menu',description:'Pede o cardápio',attachments:[{id:'f.png',name:' Cardápio ',kind:'image',file_name:'a.png',size:3,extra:1}]};
 const ok=normalizeIntent({...base,response_text:'Envie [arquivo: cardapio]'});
 assert.deepEqual(ok.attachments,[{id:'f.png',name:'Cardápio',kind:'image',file_name:'a.png',size:3}]);
 assert.throws(()=>normalizeIntent({...base,response_text:'Envie [arquivo: Tabela]'}),/Tabela/);
 assert.deepEqual(editorIntent().attachments,[]);
 assert.equal(formatBytes(2048),'2 KB');
});

test('@ mentions: query under the caret, search, insert, scan and rename',async()=>{
 const m=await load();
 const items=[{name:'Menu'},{name:'Menu do dia'},{name:'Tabela de preços'},{name:'Contrato'}];
 assert.deepEqual(m.mentionQuery('Envie @tab',10),{start:6,query:'tab'});
 assert.equal(m.mentionQuery('contato@empresa.com',19),null);
 assert.equal(m.mentionQuery('@menu\nnova linha',16),null);
 assert.deepEqual(m.mentionQuery('(@',2),{start:1,query:''});
 assert.deepEqual(m.filterAttachments(items,'').map(i=>i.name),items.map(i=>i.name));
 assert.deepEqual(m.filterAttachments(items,'MENU').map(i=>i.name),['Menu','Menu do dia']);
 assert.deepEqual(m.filterAttachments(items,'precos').map(i=>i.name),['Tabela de preços']);
 assert.deepEqual(m.filterAttachments(items,'rat').map(i=>i.name),['Contrato']);
 assert.deepEqual(m.applyMention('Envie @tab hoje',6,10,'Tabela de preços'),{text:'Envie @Tabela de preços hoje',caret:23});
 assert.deepEqual(m.applyMention('Envie @',6,7,'Menu'),{text:'Envie @Menu ',caret:12});
 const text='Envie @menu do dia. Preço: @Tabela de preços, @Foo e contato@x.com e @Menus';
 assert.deepEqual(m.mentionedNames(text,items),['Menu do dia','Tabela de preços']);
 assert.deepEqual(m.unknownMentions(text,items),['Foo','Menus']);
 assert.equal(m.renameMentions(text,items,'Menu do dia','Cardápio'),'Envie @Cardápio. Preço: @Tabela de preços, @Foo e contato@x.com e @Menus');
 assert.equal(m.renameMentions('@Menu e @Menu do dia',items,'Menu','Capa'),'@Capa e @Menu do dia');
});
