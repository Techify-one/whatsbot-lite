import { h } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import htm from 'htm';
import { authHeaders } from '../services/api.js';
import { editorIntent, normalizeIntent, availableTools, intentId, mentionText, renameMentions, unknownMentions } from '../utils/intentsLogic.js';
import { IntentAttachments } from './IntentAttachments.js';
import { MentionTextarea } from './MentionTextarea.js';
const html = htm.bind(h);

function Help({text}) {
  return html`<span class="ie-help"><button type="button" class="ie-help-button" aria-label=${text} title=${text}>?</button><span class="ie-help-tip" role="tooltip">${text}</span></span>`;
}
function Field({label,value,onChange,multiline=false,rows=3,hint,...props}) {
  const input={...props,value:Array.isArray(value)?value.join('\n'):value ?? '',onInput:e=>onChange(e.target.value),class:'wa-field ie-input'};
  return html`<label class="ie-field"><span class="ie-field-label">${label}${hint && html`<${Help} text=${hint} />`}</span>${multiline?html`<textarea rows=${rows} ...${input} />`:html`<input ...${input} />`}</label>`;
}
function Icon({type}) {
  return html`<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${type==='text'?html`<path d="M4 5h16v12H9l-5 4V5Zm4 4h8m-8 4h5" />`:type==='plugin'?html`<path d="M9 3H4v6H2a3 3 0 0 0 0 6h2v6h6v-2a3 3 0 0 1 6 0v2h5v-6h-2a3 3 0 0 1 0-6h2V3h-6v2a3 3 0 0 1-6 0V3Z" />`:html`<path d="m14 6 4 4M4 20l8-8m-6 8-2-2M14 3a6 6 0 0 0-6 8L3 16a3 3 0 0 0 4 4l6-6a6 6 0 0 0 8-7l-4 4-4-4 4-4h-3Z" />`}</svg>`;
}
export function IntentEditor({initial,tools,busy,error:serverError,onSave,onCancel}) {
  const [draft,setDraft]=useState(()=>editorIntent(initial));
  const [error,setError]=useState('');
  const [groups,setGroups]=useState([]), [groupError,setGroupError]=useState(''), [groupsBusy,setGroupsBusy]=useState(false);
  const [groupSearch,setGroupSearch]=useState('');
  const groupsMounted=useRef(true), groupsRequest=useRef(0);
  useEffect(()=>()=>{groupsMounted.current=false;},[]);
  async function refreshGroups() {
    const request=++groupsRequest.current;setGroupsBusy(true);setGroupError('');
    try {const response=await fetch('/api/intents/groups',{headers:authHeaders()});const result=await response.json();if(!response.ok || !result.ok)throw Error(result.error || 'Não foi possível atualizar os grupos.');if(groupsMounted.current && request===groupsRequest.current)setGroups(result.data || []);}
    catch(e){if(groupsMounted.current && request===groupsRequest.current)setGroupError(e.message);}
    finally{if(groupsMounted.current && request===groupsRequest.current)setGroupsBusy(false);}
  }
  useEffect(()=>{if(draft.allow_groups)refreshGroups();},[draft.allow_groups]);
  const formRef=useRef(null), busyRef=useRef(busy), cancelRef=useRef(onCancel);
  busyRef.current=busy;cancelRef.current=onCancel;
  useEffect(()=>{
    const previous=document.activeElement, overflow=document.body.style.overflow;
    document.body.style.overflow='hidden';formRef.current?.querySelector('textarea')?.focus();
    function keyboard(e) {
      if(e.key==='Escape' && !e.defaultPrevented && !busyRef.current){e.preventDefault();cancelRef.current();}
      if(e.key!=='Tab')return;
      const nodes=[...formRef.current.querySelectorAll('button,input,textarea,select,summary,a[href]')].filter(el=>!el.disabled && el.getClientRects().length);
      const first=nodes[0],last=nodes[nodes.length-1];
      if(e.shiftKey && document.activeElement===first){e.preventDefault();last?.focus();}
      else if(!e.shiftKey && document.activeElement===last){e.preventDefault();first?.focus();}
    }
    document.addEventListener('keydown',keyboard);
    return()=>{document.body.style.overflow=overflow;document.removeEventListener('keydown',keyboard);previous?.focus();};
  },[]);
  const change=(key,value)=>setDraft(d=>({...d,[key]:value}));
  const instructionKey=draft.action_type==='text'?'response_text':'instructions';
  // "Citar" inserts "@Nome" at the last caret position in the instructions (end when unknown).
  const caret=useRef(null);
  function cite(name) {
    const current=String(draft[instructionKey] || '');
    const at=caret.current===null?current.length:Math.min(caret.current,current.length);
    const before=current.slice(0,at), after=current.slice(at);
    const text=(before && !/\s$/.test(before)?' ':'')+mentionText(name)+(after && !/^[\s.,;:!?)]/.test(after)?' ':'');
    change(instructionKey,before+text+after);
    caret.current=before.length+text.length;
  }
  // Renaming a file rewrites its @mentions, so the instructions keep pointing to it.
  function changeAttachments(items) {
    setDraft(d=>{
      const previous=d.attachments || [];
      let response_text=d.response_text, instructions=d.instructions;
      for(const item of items){
        const old=previous.find(p=>p.id===item.id);
        if(old && old.name!==item.name){
          response_text=renameMentions(response_text,previous,old.name,item.name);
          instructions=renameMentions(instructions,previous,old.name,item.name);
        }
      }
      return {...d,attachments:items,response_text,instructions};
    });
  }
  const instructionsText=String(draft[instructionKey] || '');
  const strayMentions=(draft.attachments || []).length || instructionsText.includes('@')?unknownMentions(instructionsText,draft.attachments || []):[];
  const mentionHint='Digite @ para citar um arquivo anexado.';
  const selected=draft.tools || [];
  const plugins=[...new Set(tools.filter(t=>t.plugin_id && t.available!==false).map(t=>t.plugin_id))];
  if(draft.action_plugin_id && !plugins.includes(draft.action_plugin_id))plugins.push(draft.action_plugin_id);
  function changeAction(type) {
    caret.current=null;
    setDraft(d=>({...d,action_type:type,tools:[],tool_parameters:{},required_capabilities:[],action_plugin_id:null}));
  }
  function save(e) {
    e.preventDefault();if(busy)return;
    try {
      setError('');
      if(draft.enabled && !draft.allow_all_contacts && !(draft.allow_groups && draft.groups?.length) && !(Array.isArray(draft.contacts)?draft.contacts:String(draft.contacts || '').split('\n')).some(value=>String(value).trim())) {
        throw Error('Escolha os contatos autorizados ou permita todos os contatos em Permissões e início.');
      }
      const name=draft.name.trim() || draft.description.trim().split('\n')[0].slice(0,120);
      onSave(normalizeIntent({...draft,name,id:draft.id || intentId(name)}));
    } catch(e){setError(e.message);}
  }
  return html`<div class="intent-modal-backdrop"><form ref=${formRef} onSubmit=${save} role="dialog" aria-modal="true" aria-labelledby="intent-editor-title" class="intent-modal" aria-label="Editor de intenção" aria-busy=${busy}>
    <header class="ie-header"><div class="ie-title"><span class="ie-title-icon"><${Icon} type=${draft.action_type} /></span><h2 id="intent-editor-title">${initial.id?'Editar intenção':'Nova intenção'}</h2></div><button type="button" class="ie-close" aria-label="Fechar editor" disabled=${busy} onClick=${onCancel}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" /></svg></button></header>
    <div class="ie-body">
      ${(error || serverError) && html`<p class="ie-error" role="alert">${error || serverError}</p>`}
      <div class="ie-main-grid">
        <section class="ie-trigger"><${Field} label="Nome na lista (opcional)" value=${draft.name} onChange=${v=>change('name',v)} maxlength="120" placeholder="Ex.: Agendar reunião" /><h3>Quando reconhecer</h3><${Field} label="O que a pessoa pede?" value=${draft.description} onChange=${v=>change('description',v)} multiline rows="4" required maxlength="3000" placeholder="Ex.: A pessoa quer marcar uma reunião comigo." /></section>
        <section class="ie-action"><h3>Como responder</h3><div class="ie-action-picker" role="group" aria-label="Tipo de resposta">${[['text','Instruções'],['tool','Ferramenta'],['plugin','Plugin']].map(([type,label])=>html`<button key=${type} type="button" class=${'ie-action-option '+(draft.action_type===type?'is-selected':'')} aria-pressed=${draft.action_type===type} onClick=${()=>changeAction(type)}><${Icon} type=${type} /><span>${label}</span></button>`)}</div>
          ${draft.action_type==='text'?html`<${MentionTextarea} label="Instruções do que deve ser feito" value=${draft.response_text} onChange=${v=>change('response_text',v)} items=${draft.attachments || []} onCaret=${at=>{caret.current=at;}} rows="5" required maxlength="6000" placeholder="Ex.: ofereça três horários de teste, peça o e-mail e confirme a opção escolhida. Se pedirem o cardápio, envie @Cardápio." />`:draft.action_type==='plugin'?html`<label class="ie-field"><span>Plugin</span><select class="wa-field ie-input" required value=${draft.action_plugin_id || ''} onChange=${e=>{setDraft(d=>({...d,action_plugin_id:e.target.value,tools:tools.filter(t=>t.plugin_id===e.target.value && t.available!==false).map(t=>t.name),tool_parameters:{}}));}}><option value="">Selecione um plugin</option>${plugins.map(id=>html`<option value=${id}>${id}${!tools.some(t=>t.plugin_id===id && t.available!==false)?' — indisponível':''}</option>`)}</select></label>${!plugins.length?html`<div class="ie-empty"><${Icon} type="plugin" /><span>Nenhum plugin com ferramentas ativo.</span><a href="/plugins" target="_blank" rel="noopener noreferrer">Gerenciar plugins</a></div>`:draft.action_plugin_id && html`<p class="ie-caption">${tools.filter(t=>t.plugin_id===draft.action_plugin_id && t.available!==false).map(t=>t.label || t.name).join(', ') || 'Plugin indisponível.'}</p>`}`:html`<div class="ie-tool-list" aria-label="Escolher ferramentas">${availableTools(tools,selected).map(tool=>html`<label class="ie-tool-option" key=${tool.name}><input type="checkbox" checked=${selected.includes(tool.name)} disabled=${tool.available===false && !selected.includes(tool.name)} onChange=${e=>change('tools',e.target.checked?[...selected,tool.name]:selected.filter(n=>n!==tool.name))} /><span>${tool.label || tool.name}<small>${tool.plugin_id || 'Sistema'}${tool.available===false?' — indisponível':''}</small></span></label>`)}${!tools.length && html`<div class="ie-empty"><${Icon} type="tool" /><span>Nenhuma ferramenta disponível.</span><a href="/plugins" target="_blank" rel="noopener noreferrer">Ativar um plugin</a></div>`}</div>`}
          ${draft.action_type!=='text' && html`<${MentionTextarea} label="Instruções para a tarefa (opcional)" value=${draft.instructions} onChange=${v=>change('instructions',v)} items=${draft.attachments || []} onCaret=${at=>{caret.current=at;}} rows="3" placeholder="Ex.: confirme data e horário, agende e envie a confirmação." />`}
          <p class="ie-caption mt-caption">${mentionHint}${strayMentions.length?html` <span class="ia-warn">${strayMentions.map(w=>'@'+w).join(', ')} não ${strayMentions.length>1?'correspondem':'corresponde'} a nenhum arquivo anexado e não será enviado.</span>`:''}</p>
          <${IntentAttachments} items=${draft.attachments || []} disabled=${busy} onChange=${changeAttachments} onCite=${cite} />
        </section>
      </div>
      <section class="ie-essential" aria-label="Permissões e início"><h3>Permissões e início</h3><div class="ie-options-grid"><div class="ie-stack"><label class="ie-field"><span>Quem pode usar?</span><select class="wa-field ie-input" value=${draft.allow_all_contacts?'all':'selected'} onChange=${e=>change('allow_all_contacts',e.target.value==='all')}><option value="selected">Somente contatos autorizados</option><option value="all">Todos os contatos individuais</option></select></label>${!draft.allow_all_contacts && html`<${Field} label="Contatos autorizados (um número por linha)" value=${draft.contacts} onChange=${v=>change('contacts',v)} multiline rows="3" placeholder="5511999999999" />`}</div><div class="ie-stack"><label class="ie-field"><span>Ao reconhecer o pedido</span><select class="wa-field ie-input" value=${draft.policy} onChange=${e=>change('policy',e.target.value)}><option value="automatic">Iniciar automaticamente</option><option value="contact_confirmation">Pedir confirmação ao contato</option><option value="owner_approval">Pedir minha aprovação</option><option value="deny">Não executar</option></select></label><p class="ie-caption">Ações que alteram dados exigem sua aprovação dos detalhes.</p></div></div></section>
      <section class="ie-essential" aria-label="Encerramento"><h3>Encerramento</h3><div class="ie-options-grid">
        <${Field} label="Quando a tarefa está concluída?" value=${draft.success_criteria} onChange=${v=>change('success_criteria',v)} multiline rows="2" placeholder="Ex.: reunião criada e confirmação enviada. Se deixar vazio, a IA conclui ao atender o pedido." />
        <${Field} label="Quando cancelar ou passar para uma pessoa?" value=${draft.cancel_criteria} onChange=${v=>change('cancel_criteria',v)} multiline rows="2" placeholder="Ex.: pedido cancelado, falta de disponibilidade ou solicitação de atendimento humano." />
      </div></section>
      <details class="ie-disclosure"><summary><span>Opções avançadas</span><small>Prazo, precisão e exemplos</small><span class="ie-chevron" aria-hidden="true">⌄</span></summary><div class="ie-disclosure-body ie-options-grid">
        <div class="ie-numbers"><${Field} hint="0 significa sem prazo máximo: a tarefa pode aguardar a resposta do contato pelo tempo necessário. Um valor maior que zero limita o tempo desde a abertura, incluindo esperas e aprovações." label="Duração máxima (segundos; 0 = sem limite)" type="number" min="0" max="86400" value=${draft.timeout_seconds} onChange=${v=>change('timeout_seconds',v)} /><${Field} hint="Segurança mínima exigida para aceitar a classificação. Ex.: 0,85 equivale a 85%. Quanto maior o valor, mais seletiva a detecção. Abaixo dele ou com classificação ambígua, o sistema não faz nada e não solicita aprovação." label="Confiança mínima" type="number" min="0.5" max="1" step="0.01" value=${draft.min_confidence} onChange=${v=>change('min_confidence',v)} /></div>
        <div class="ie-stack"><div class="ie-groups"><label class="ie-check"><input type="checkbox" checked=${draft.allow_groups} onChange=${e=>change('allow_groups',e.target.checked)} />Permitir em grupos autorizados</label>${draft.allow_groups && html`<div class="ie-stack"><div class="ie-group-toolbar"><span class="ie-caption">Somente os grupos marcados serão avaliados.</span><button type="button" class="ie-button" disabled=${groupsBusy} onClick=${refreshGroups}>${groupsBusy?'Atualizando…':'Atualizar grupos'}</button></div>${groupError && html`<p class="ie-error" role="alert">${groupError}</p>`}<label class="ie-field"><span>Buscar grupo</span><input class="wa-field ie-input" type="search" value=${groupSearch} onInput=${e=>setGroupSearch(e.target.value)} placeholder="Digite o nome do grupo…" /></label><div class="ie-group-list">${[...groups,...(draft.groups || []).filter(id=>!groups.some(group=>group.id===id)).map(id=>({id,name:'Grupo salvo — '+id}))].filter(group=>String(group.name+' '+group.id).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().includes(groupSearch.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase())).map(group=>html`<label class="ie-tool-option" key=${group.id}><input type="checkbox" checked=${(draft.groups || []).includes(group.id)} onChange=${e=>change('groups',e.target.checked?[...(draft.groups || []),group.id]:(draft.groups || []).filter(id=>id!==group.id))} /><span>${group.name}</span></label>`)}${!groupsBusy && !groups.length && !(draft.groups || []).length && !groupError && html`<p class="ie-caption">Nenhum grupo encontrado no WhatsApp conectado.</p>`}</div></div>`}</div></div>
        <${Field} label="Exemplos positivos (um por linha)" value=${draft.positive_examples} onChange=${v=>change('positive_examples',v)} multiline rows="2" /><${Field} label="Exemplos negativos (um por linha)" value=${draft.negative_examples} onChange=${v=>change('negative_examples',v)} multiline rows="2" /><${Field} hint="Dados que o agente precisa obter para executar e concluir a tarefa. Exemplo de agendamento: data, horário, fuso e participantes. Não são palavras-chave para detectar a intenção. A IA pode perguntar ao contato o que estiver faltando; não é uma validação automática de campos." label="Dados para concluir a tarefa (um por linha)" value=${draft.required_data} onChange=${v=>change('required_data',v)} multiline rows="2" />

        ${initial.id && html`<p class="ie-caption ie-span">Identificador: ${initial.id}</p>`}
      </div></details>
    </div>
    <footer class="ie-footer"><label class="ie-toggle"><input type="checkbox" checked=${draft.enabled} onChange=${e=>change('enabled',e.target.checked)} /><span class="ie-switch" aria-hidden="true"></span><span>Intenção ativa</span></label><div class="ie-footer-actions"><button class="ie-button" type="button" disabled=${busy} onClick=${onCancel}>Cancelar</button><button class="ie-button ie-button-primary" type="submit" disabled=${busy}>${busy?'Salvando…':'Salvar intenção'}</button></div></footer>
  </form></div>`;
}
