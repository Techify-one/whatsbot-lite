import { h } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import htm from 'htm';
import { authHeaders, handleUnauthorized } from '../services/api.js';
import { decisionModels, TECHIFY_DECISION_MODELS } from '../utils/intentsLogic.js';
const html = htm.bind(h);
const fieldClass = 'wa-field w-full border border-wa-border rounded-lg px-3 py-2 text-sm';
const buttonClass = 'border border-wa-border rounded-lg px-3 py-2 text-xs hover:bg-wa-hover disabled:opacity-50';

// Controlled by ConfigPanel: no independent save and no second API credential.
export function IntentSettings({enabled, classifier, onEnabledChange, onClassifierChange}) {
  const [catalog,setCatalog]=useState({models:[],available:false});
  const [loading,setLoading]=useState(false);
  const mounted=useRef(true);
  async function refresh(signal) {
    setLoading(true);
    try {
      const response=await fetch('/api/intents/models',{headers:authHeaders(),signal});
      if(response.status===401)handleUnauthorized();
      const result=await response.json();
      if(mounted.current)setCatalog(result.data || {models:[],available:false});
    } catch(e) {
      if(e.name!=='AbortError' && mounted.current)setCatalog({models:[],available:false,reason:'Não foi possível atualizar o catálogo. Confira a chave Techify e a conexão.'});
    } finally {if(mounted.current)setLoading(false);}
  }
  useEffect(()=>{mounted.current=true;const controller=new AbortController();refresh(controller.signal);return()=>{mounted.current=false;controller.abort();};},[]);
  const models=decisionModels(catalog);
  const current=classifier || {};
  const model=TECHIFY_DECISION_MODELS.includes(current.model)?current.model:TECHIFY_DECISION_MODELS[0];
  const change=(key,value)=>onClassifierChange({...current,provider:'techify_decisions',[key]:value});
  return html`<div class="space-y-3">
    <label class="flex items-center gap-2 text-sm font-semibold text-wa-text cursor-pointer" title="Reconhece pedidos cadastrados, executa somente a tarefa autorizada e volta ao silêncio ao concluir. O agente automático é configurado separadamente na aba Agente."><input type="checkbox" checked=${!!enabled} onChange=${e=>onEnabledChange(e.target.checked)} class="w-4 h-4 rounded border-wa-border accent-wa-teal" />Ativar detecção de intenções</label>
    <div><label for="intent-decision-model" class="block text-sm font-semibold text-wa-text mb-1">Modelo de decisão</label><select id="intent-decision-model" class=${fieldClass} value=${model} title="Usa a mesma chave de API Techify do sistema. O modelo do chat executa as tarefas autorizadas." onChange=${e=>change('model',e.target.value)}>${models.map(entry=>html`<option key=${entry.id} value=${entry.id} disabled=${!entry.available}>${entry.name}${entry.available?'':' — indisponível'}</option>`)}</select></div>
    <details class="intent-setting-advanced"><summary>Avançado</summary><div class="intent-setting-advanced-body"><div class="grid grid-cols-1 sm:grid-cols-2 gap-3">${[
      ['context_limit','Mensagens de contexto',20,10,50,1],
      ['timeout_seconds','Tempo limite (segundos)',30,5,120,1],
      ['max_calls_per_minute','Chamadas por minuto',20,1,100000,1],
      ['daily_budget_usd','Limite diário estimado (US$)',1,0.01,100,0.01],
    ].map(([key,label,fallback,min,max,step])=>html`<label class="block text-xs text-wa-secondary space-y-1"><span>${label}</span><input type="number" class=${fieldClass} value=${current[key] ?? fallback} min=${min} max=${max} step=${step} onInput=${e=>change(key,Number(e.target.value))} /></label>`)}</div><div class="flex flex-wrap items-center gap-3 mt-3"><button type="button" class=${buttonClass} disabled=${loading} onClick=${()=>refresh()}>${loading?'Atualizando…':'Atualizar catálogo'}</button>${!catalog.available && html`<span class="text-xs text-wa-secondary">${catalog.reason || 'Catálogo não confirmado. Salve a chave Techify e atualize.'}</span>`}</div></div></details>
  </div>`;
}
