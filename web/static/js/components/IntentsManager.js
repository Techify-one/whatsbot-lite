import { h } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import htm from 'htm';
import { DataTable } from './DataTable.js';
import { IntentEditor } from './IntentEditor.js';
import { authHeaders, handleUnauthorized } from '../services/api.js';
import { taskLabels, decisionModels, actionLabel } from '../utils/intentsLogic.js';
const html = htm.bind(h);
const fieldClass = 'wa-field w-full border border-wa-border rounded px-3 py-2 text-sm';
const buttonClass = 'border border-wa-border rounded px-3 py-2 text-sm hover:bg-wa-hover disabled:opacity-50';
async function api(path='', method='GET', body, signal) {
  const response = await fetch('/api/intents'+path, {method, headers:authHeaders({'Content-Type':'application/json'}), body:body === undefined ? undefined : JSON.stringify(body), signal});
  if(response.status === 401) handleUnauthorized();
  const result = await response.json();
  if(!response.ok || !result.ok) throw Error(result.error || 'Não foi possível concluir a solicitação.');
  return result.data;
}
function Field({label, value, onChange, multiline=false, ...props}) {
  return html`<label class="block text-sm space-y-1"><span>${label}</span>${multiline
    ? html`<textarea class=${fieldClass} rows="3" value=${Array.isArray(value)?value.join('\n'):value || ''} onInput=${e=>onChange(e.target.value)} ...${props} />`
    : html`<input class=${fieldClass} value=${value ?? ''} onInput=${e=>onChange(e.target.value)} ...${props} />`}</label>`;
}
export function IntentsManager({onBack}) {
  const [intents,setIntents]=useState([]), [tools,setTools]=useState([]), [tasks,setTasks]=useState([]), [decisions,setDecisions]=useState([]);
  const [settings,setSettings]=useState(null), [editor,setEditor]=useState(null), [error,setError]=useState(''), [notice,setNotice]=useState(''), [busy,setBusy]=useState(false);
  const [testText,setTestText]=useState(''), [testPhone,setTestPhone]=useState(''), [testResult,setTestResult]=useState(null);
  const [catalog,setCatalog]=useState({models:[],available:false,reason:'Catálogo Techify ainda não carregado.'});
  const [search,setSearch]=useState('');
  const mounted=useRef(true), operation=useRef(false);
  function openEditor(intent, replace=false) {
    const url=new URL(window.location.href);
    if(intent===null)url.searchParams.delete('intent');
    else url.searchParams.set('intent',intent.id || 'new');
    window.history[replace?'replaceState':'pushState']({},'',url.pathname+url.search+url.hash);
    setError('');setEditor(intent);
  }
  function restoreEditor(rows) {
    const id=new URLSearchParams(window.location.search).get('intent');
    if(!id){setEditor(null);return;}
    if(id==='new'){setEditor({});return;}
    const intent=rows.find(row=>row.id===id);
    setEditor(intent || null);
    if(!intent)setError('Intenção não encontrada. Ela pode ter sido excluída.');
  }
  useEffect(()=>{const restore=()=>restoreEditor(intents);window.addEventListener('popstate',restore);return()=>window.removeEventListener('popstate',restore);},[intents]);
  async function refresh(signal) {
    const [i,t,s,r,d,m]=await Promise.all([api('', 'GET',undefined,signal),api('/tools','GET',undefined,signal),api('/settings','GET',undefined,signal),api('/tasks','GET',undefined,signal),api('/decisions','GET',undefined,signal),api('/models','GET',undefined,signal).catch(e=>{if(e.name==='AbortError')throw e;return {models:[],available:false,reason:'Não foi possível consultar o catálogo Techify. Tente atualizar novamente.'};})]);
    if(!mounted.current)return;
    restoreEditor(i || []);setIntents(i || []);setTools(t || []);setSettings(s);setTasks(r || []);setDecisions(d || []);setCatalog(m || {models:[],available:false,reason:'Catálogo Techify indisponível.'});
  }
  useEffect(()=>{mounted.current=true;const controller=new AbortController();refresh(controller.signal).catch(e=>{if(e.name!=='AbortError')setError(e.message);});return()=>{mounted.current=false;controller.abort();};},[]);
  async function run(fn, message) {
    if(operation.current)return;operation.current=true;setBusy(true);setError('');setNotice('');
    try{await fn();if(mounted.current){await refresh();setNotice(message || 'Salvo.');}}catch(e){if(mounted.current)setError(e.message);}finally{operation.current=false;if(mounted.current)setBusy(false);}
  }
  const techify=settings?.provider==='techify_decisions';
  const models=decisionModels(catalog);
  const selectedModel=models.find(m=>m.id===settings?.model);
  const policyLabels={automatic:'Automático',contact_confirmation:'Confirmação do contato',owner_approval:'Minha aprovação',deny:'Não executar'};
  const actionType=intent=>intent.action_type==='text'?'Texto':intent.action_type==='plugin'?'Plugin':'Ferramenta';
  const scopeLabel=intent=>intent.allow_all_contacts?(intent.allow_groups?'Individuais e grupos':'Todos os individuais'):(intent.contacts?.length || 0)+' contato(s) autorizado(s)';
  const fold=value=>String(value || '').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
  const filteredIntents=intents.filter(intent=>fold([intent.name,intent.description,actionLabel(intent,tools),intent.response_text].join(' ')).includes(fold(search)));
  const columns=[
    {key:'name',label:'Intenção',hideable:false,width:300,minWidth:180,grow:true,sort:true,render:intent=>html`<button type="button" class="intent-table-name" disabled=${busy} onClick=${()=>openEditor(intent)}>${intent.name}</button><span class="intent-table-description" title=${intent.description}>${intent.description}</span>`},
    {key:'action_type',label:'Tipo de ação',width:145,minWidth:110,sort:actionType,render:intent=>html`<span class=${'intent-table-badge '+(intent.action_type==='text'?'is-text':intent.action_type==='plugin'?'is-plugin':'is-tool')}>${actionType(intent)}</span>`},
    {key:'action',label:'Resposta ou ferramenta',width:290,minWidth:160,sort:intent=>intent.action_type==='text'?intent.response_text:actionLabel(intent,tools),render:intent=>html`<span class="intent-table-detail" title=${intent.action_type==='text'?intent.response_text:actionLabel(intent,tools)}>${intent.action_type==='text'?intent.response_text || 'Texto não informado':actionLabel(intent,tools)}</span>`},
    {key:'enabled',label:'Estado',width:115,minWidth:95,sort:intent=>intent.enabled?1:0,render:intent=>html`<span class=${'intent-table-badge '+(intent.enabled?'is-active':'is-inactive')}><span aria-hidden="true">●</span>${intent.enabled?'Ativa':'Inativa'}</span>`},
    {key:'policy',label:'Início da tarefa',width:200,hidden:true,sort:intent=>policyLabels[intent.policy] || intent.policy,render:intent=>policyLabels[intent.policy] || intent.policy},
    {key:'scope',label:'Conversas autorizadas',width:210,hidden:true,sort:scopeLabel,render:scopeLabel},
    {key:'timeout_seconds',label:'Prazo máximo',width:140,hidden:true,sort:true,render:intent=>intent.timeout_seconds?Math.round(intent.timeout_seconds/60)+' min':'Sem limite'},
  ];
  return html`<div class="intents-page text-wa-text">
    <header class="intents-page-header"><div class="intents-page-title"><button type="button" class="intents-back" onClick=${onBack} aria-label="Voltar às conversas"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m12 5-7 7 7 7M5 12h15" /></svg></button><h1>Intenções</h1></div><div class="intent-table-controls"><label class="intent-table-search"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></svg><input type="search" value=${search} onInput=${e=>setSearch(e.target.value)} aria-label="Buscar intenções" placeholder="Buscar intenção…" /></label><button class="ie-button ie-button-primary" disabled=${busy} onClick=${()=>openEditor({})}><span aria-hidden="true">+</span> Nova intenção</button></div></header>
    ${error && editor===null && html`<p role="alert" class="ie-error">${error}</p>`}${notice && html`<p role="status" class="intents-notice">${notice}</p>`}
    <section class="intents-table" aria-label="Intenções cadastradas">
      <${DataTable} tableId="intents-netops" rowKey=${intent=>intent.id} urlSort=${true} caption="Intenções cadastradas" columns=${columns} rows=${filteredIntents} loading=${!settings && !error} defaultSort=${{key:'name',dir:'asc'}} empty=${search?'Nenhuma intenção corresponde à busca.':'Nenhuma intenção cadastrada. Clique em Nova intenção para começar.'}
        actions=${intent=>html`<div class="intent-table-actions"><button type="button" class="sm is-primary" disabled=${busy} onClick=${()=>openEditor(intent)}>Editar</button><button type="button" class="sm" disabled=${busy} aria-label=${(intent.enabled?'Desativar ':'Ativar ')+intent.name} onClick=${()=>run(()=>api('/'+encodeURIComponent(intent.id),'PUT',{...intent,enabled:!intent.enabled}),'Estado atualizado.')}>${intent.enabled?'Desativar':'Ativar'}</button><button type="button" class="sm is-danger" disabled=${busy} aria-label=${'Excluir '+intent.name} title="Excluir intenção" onClick=${()=>{if(window.confirm('Excluir a intenção '+intent.name+'?'))run(()=>api('/'+encodeURIComponent(intent.id),'DELETE'),'Intenção excluída.');}}><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6h18M9 6V4h6v2M5 6l1 14h12l1-14M10 10v6m4-6v6" /></svg></button></div>`} />
    </section>
    ${editor!==null && html`<${IntentEditor} key=${editor.id || 'new'} initial=${editor} tools=${tools} busy=${busy} error=${error} onCancel=${()=>openEditor(null)} onSave=${draft=>run(async()=>{const saved=await api(editor.id?'/'+encodeURIComponent(editor.id):'',editor.id?'PUT':'POST',draft);openEditor(saved || {...draft,id:editor.id || draft.id},true);},'Intenção salva.')} />`}
    <details class="intents-support"><summary>Testar uma mensagem e ver decisões</summary><div class="space-y-4 mt-4">
    <section class="border border-wa-border rounded-lg p-4 space-y-3 bg-wa-bg"><h2 class="font-semibold text-lg">Teste de classificação</h2><p class="text-sm text-wa-secondary">Não envia mensagens nem executa ferramentas. A consulta ao classificador pode consumir crédito no provedor configurado.</p>
      <${Field} label="Conversa para testar elegibilidade" value=${testPhone} onChange=${setTestPhone} placeholder="Identificador do contato ou grupo" />
      <${Field} label="Mensagem de exemplo" value=${testText} onChange=${setTestText} multiline />
      <button class=${buttonClass} disabled=${busy || !testText.trim() || (techify && !selectedModel?.available)} onClick=${()=>run(async()=>setTestResult(await api('/test','POST',{text:testText,phone:testPhone})),'Simulação concluída, sem mensagens ou ferramentas.')}>Testar sem executar</button>
      ${testResult && html`<pre class="whitespace-pre-wrap break-words text-sm p-3 border border-wa-border rounded" aria-label="Resultado da simulação">${JSON.stringify(testResult,null,2)}</pre>`}
    </section>
    <details class="border border-wa-border rounded p-3"><summary>Últimas decisões silenciosas</summary><pre class="whitespace-pre-wrap break-words text-xs">${JSON.stringify(decisions,null,2)}</pre></details>
    </div></details>
    <details class="intents-support"><summary>Tarefas, aprovações e histórico</summary><section class="space-y-3 mt-4"><div class="flex justify-between items-center"><h2 class="font-semibold text-lg">Tarefas e histórico</h2><button class=${buttonClass} disabled=${busy} onClick=${()=>run(async()=>{},'Histórico atualizado.')}>Atualizar</button></div>
      ${tasks.map(task=>html`<article key=${task.id} class="border border-wa-border rounded bg-wa-bg p-3 space-y-2"><div><strong>${task.intent_name || task.intent_id}</strong> · ${taskLabels[task.state || task.status] || task.state || task.status}<p class="text-sm text-wa-secondary">Conversa: ${task.phone || task.conversation_id} · ${task.created_at || ''}</p></div><p class="text-sm">${task.reason || task.error || ''}</p>${task.payload?.outcome_unknown && html`<p role="alert" class="text-red-600">Resultado externo incerto. A conversa está bloqueada para novas tarefas. Verifique a integração antes de cancelar ou transferir; aprovar novamente não é permitido.</p>`}${task.payload?.pending_operation && html`<section class="border border-amber-400 rounded p-3 space-y-2" aria-label="Operação aguardando aprovação"><strong>Revise a operação exata antes de aprovar</strong><p class="text-sm">Ferramenta: ${task.payload.pending_operation.tool} · Conversa: ${task.phone}</p><pre class="whitespace-pre-wrap break-words text-sm">${JSON.stringify(task.payload.pending_operation.args,null,2)}</pre><p class="text-sm">A aprovação autoriza esta ferramenta com estes parâmetros. Confira destinatários, datas, valores e demais efeitos.</p></section>`}<div class="flex flex-wrap gap-2">${['pause','cancel','transfer','approve'].map(action=>html`<button class=${buttonClass} disabled=${busy || ['completed','cancelled','expired','transferred','failed'].includes(task.state || task.status) || (action==='approve' && (task.payload?.outcome_unknown || !['waiting_owner','paused'].includes(task.state || task.status)))} onClick=${()=>{if(task.payload?.outcome_unknown && !window.confirm('Verificou o resultado real na integração e reconciliou a operação? Liberar a conversa sem conferir pode duplicar ações.'))return;if(action==='approve' && !window.confirm(task.payload?.pending_operation ? 'Autorizar '+task.payload.pending_operation.tool+' com os parâmetros exibidos para '+task.phone+'?' : 'Iniciar esta tarefa com as ferramentas selecionadas? Operações de escrita terão aprovação específica.'))return;run(()=>api('/tasks/'+encodeURIComponent(task.id)+'/'+action,'POST',{reconciled:!!task.payload?.outcome_unknown}),'Tarefa atualizada.');}}>${{pause:'Pausar',cancel:'Cancelar',transfer:'Transferir para humano',approve:'Aprovar'}[action]}</button>`)}</div>${task.audit && html`<details><summary class="text-sm cursor-pointer">Decisões e diagnóstico</summary><pre class="whitespace-pre-wrap break-words text-xs">${JSON.stringify(task.audit,null,2)}</pre></details>`}</article>`)}
      ${!tasks.length && html`<p class="text-wa-secondary">Nenhuma execução registrada.</p>`}
    </section></details>
  </div>`;
}
