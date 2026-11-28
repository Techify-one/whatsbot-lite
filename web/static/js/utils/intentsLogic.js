// Pure form helpers shared by the administrative screen and offline tests.
export const lines = value => Array.isArray(value) ? value : String(value || '').split('\n').map(v => v.trim()).filter(Boolean);
export function newIntent() {
  return {id:'', name:'', description:'', positive_examples:[], negative_examples:[], enabled:false,
    priority:0, min_confidence:0.85, contacts:[], allow_all_contacts:false, allow_groups:false, groups:[], tools:[], tool_parameters:{},
    instructions:'', required_capabilities:[], required_data:[], success_criteria:'', cancel_criteria:'', timeout_seconds:0,
    policy:'owner_approval', ambiguous_policy:'silent', agent_id:null, action_type:'tool', response_text:'', action_plugin_id:null};
}
// UI defaults only: existing definitions and plugin/API defaults remain unchanged.
export function editorIntent(initial={}) {
  return {...newIntent(),...(!initial.id?{action_type:'text',allow_all_contacts:true,policy:'automatic',enabled:true}:{}),...initial};
}
export function normalizeIntent(draft, parameters) {
  const data = {...draft};
  for (const key of ['positive_examples','negative_examples','contacts','required_data','required_capabilities','groups']) data[key] = lines(data[key]);
  if (!/^[a-z][a-z0-9_]{0,99}$/.test(data.id)) throw Error('Identificador: use 1–100 letras minúsculas, números e sublinhado, começando por letra.');
  if (!data.name.trim() || !data.description.trim()) throw Error('Informe nome e descrição.');
  data.priority = Number(data.priority); data.min_confidence = Number(data.min_confidence); data.timeout_seconds = Number(data.timeout_seconds);
  if (!Number.isFinite(data.min_confidence) || data.min_confidence < 0.5 || data.min_confidence > 1) throw Error('Confiança deve estar entre 0,5 e 1.');
  if (!Number.isInteger(data.priority) || !Number.isFinite(data.timeout_seconds) || data.timeout_seconds < 0 || data.timeout_seconds > 86400 || data.priority < -100 || data.priority > 100) throw Error('Informe prioridade inteira de -100 a 100 e duração de 0 a 86400 segundos (0 = sem limite).');
  if (parameters !== undefined) {
    try { data.tool_parameters = JSON.parse(parameters || '{}'); } catch { throw Error('Parâmetros das ferramentas: JSON inválido.'); }
  }
  if (!data.tool_parameters || Array.isArray(data.tool_parameters) || typeof data.tool_parameters !== 'object') throw Error('Parâmetros devem ser um objeto JSON.');
  data.tools = [...new Set(data.tools || [])];
  if (data.action_type === 'text') {
    if (!String(data.response_text || '').trim()) throw Error('Escreva as instruções para a tarefa.');
    data.tools = []; data.tool_parameters = {}; data.required_capabilities = []; data.action_plugin_id = null;
  } else if (data.action_type === 'plugin') {
    if (!data.action_plugin_id) throw Error('Selecione um plugin.');
  } else {
    data.action_type = 'tool'; data.action_plugin_id = null;
    if (data.enabled && !data.tools.length) throw Error('Selecione uma ferramenta para ativar a intenção.');
  }
  return data;
}
export function availableTools(catalog, selected) {
  const names = new Set(catalog.map(t => t.name));
  return [...catalog, ...selected.filter(n => !names.has(n)).map(name => ({name, label:name, plugin_id:'indisponível', available:false}))];
}
export function intentId(description) {
  const stem = String(description || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 65);
  return 'intencao_' + (stem || 'nova') + '_' + Math.random().toString(36).slice(2, 9);
}
export function actionLabel(intent, tools=[]) {
  if (intent.action_type === 'text') return 'Seguir instruções';
  if (intent.action_type === 'plugin') return 'Plugin · ' + intent.action_plugin_id;
  return (intent.tools || []).map(name => tools.find(t => t.name === name)?.label || name).join(', ') || 'Ferramenta não selecionada';
}
export const taskLabels = {monitoring:'Monitorando',detected:'Intenção detectada',validating:'Validando',executing:'Executando',completed:'Concluída',cancelled:'Cancelada',expired:'Expirada',transferred:'Transferida',failed:'Falhou',paused:'Pausada',waiting_owner:'Aguardando proprietário',waiting_contact:'Aguardando contato'};

export const TECHIFY_DECISION_MODELS = Object.freeze([
  'perplexity/pplx-decider-flash-v1.2',
  'perplexity/pplx-decider-v1.2',
  'typesafe/jev-1.14',
  'google/gemini-decision-1',
  'openai/gpt-6-luna-decisions',
]);
export function decisionModels(catalog) {
  const entries = Array.isArray(catalog?.models) ? catalog.models : [];
  return TECHIFY_DECISION_MODELS.map(id => {
    const entry = entries.find(model => model.id === id);
    const names = {
      'perplexity/pplx-decider-flash-v1.2':'Perplexity Decider Flash V1.2',
      'perplexity/pplx-decider-v1.2':'Perplexity Decider V1.2',
      'typesafe/jev-1.14':'TypeSafe Jev 1.14',
      'google/gemini-decision-1':'Google Gemini Decision 1',
      'openai/gpt-6-luna-decisions':'OpenAI GPT-6 Luna Decisions',
    };
    return {id, name:entry?.name || names[id], available:catalog?.available === true && entry?.available === true,
      pricing:entry?.pricing ?? null};
  });
}
export function classifierPayload(settings, key='', removeKey=false) {
  const fields = ['enabled','provider','model','context_limit','timeout_seconds','max_calls_per_minute','daily_budget_usd','human_priority','ambiguity_margin'];
  const payload = Object.fromEntries(fields.filter(k => settings[k] !== undefined).map(k => [k,settings[k]]));
  if (settings.provider !== 'techify_decisions') {
    if(settings.base_url !== undefined) payload.base_url = settings.base_url;
    if(key) payload.api_key = key;
    if(removeKey) payload.clear_api_key = true;
  }
  return payload;
}
