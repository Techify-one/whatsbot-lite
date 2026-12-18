// Pure form helpers shared by the administrative screen and offline tests.
export const lines = value => Array.isArray(value) ? value : String(value || '').split('\n').map(v => v.trim()).filter(Boolean);
export function newIntent() {
  return {id:'', name:'', description:'', positive_examples:[], negative_examples:[], enabled:false,
    priority:0, min_confidence:0.85, contacts:[], allow_all_contacts:false, allow_groups:false, groups:[], tools:[], tool_parameters:{},
    instructions:'', required_capabilities:[], required_data:[], success_criteria:'', cancel_criteria:'', timeout_seconds:0,
    policy:'owner_approval', ambiguous_policy:'silent', agent_id:null, action_type:'tool', response_text:'', action_plugin_id:null, attachments:[]};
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
  data.attachments = normalizeAttachments(data.attachments);
  const attached = new Set(data.attachments.map(a => foldName(a.name)));
  for (const name of citedAttachmentNames((data.response_text || '') + '\n' + (data.instructions || '')))
    if (!attached.has(foldName(name))) throw Error(`As instruções citam o arquivo “${name}”, que não está anexado.`);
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

// Files an intention can send ("Arquivos para enviar"). Same limits as agent/intent_attachments.py.
export const MAX_ATTACHMENTS = 10;
export const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024;
const KIND_LABELS = {image:'Foto', video:'Vídeo', audio:'Áudio', document:'Documento'};
export const attachmentKindLabel = kind => KIND_LABELS[kind] || 'Documento';
export const foldName = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
export const attachmentCitation = name => '[arquivo: ' + String(name || '').trim() + ']';
export function citedAttachmentNames(text) {
  const seen = new Map();
  for (const match of String(text || '').matchAll(/\[\s*arquivo\s*:\s*([^\]\n]{1,80}?)\s*\]/gi)) {
    const name = match[1].trim();
    if (name && !seen.has(foldName(name))) seen.set(foldName(name), name);
  }
  return [...seen.values()];
}
export function uniqueAttachmentName(wanted, items=[]) {
  const taken = new Set(items.map(item => foldName(item.name)));
  const base = String(wanted || '').trim().slice(0, 60) || 'arquivo';
  if (!taken.has(foldName(base))) return base;
  for (let n = 2; n < 1000; n++) { const candidate = base.slice(0, 57) + ' ' + n; if (!taken.has(foldName(candidate))) return candidate; }
  return base.slice(0, 50) + ' ' + Date.now();
}
export function normalizeAttachments(items) {
  const list = Array.isArray(items) ? items : [];
  if (list.length > MAX_ATTACHMENTS) throw Error(`Uma intenção pode ter até ${MAX_ATTACHMENTS} arquivos.`);
  const seen = new Set();
  return list.map(item => {
    const name = String(item?.name || '').replace(/\s+/g, ' ').trim();
    if (!name) throw Error('Dê um nome a cada arquivo anexado.');
    if (seen.has(foldName(name))) throw Error(`Há dois arquivos com o nome “${name}”. Use nomes diferentes.`);
    seen.add(foldName(name));
    return {id:item.id, name, kind:item.kind, file_name:item.file_name, size:item.size};
  });
}
export function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return value + ' B';
  if (value < 1024 * 1024) return Math.round(value / 1024) + ' KB';
  return (value / 1024 / 1024).toFixed(value < 10 * 1024 * 1024 ? 1 : 0).replace('.', ',') + ' MB';
}

// ── @ mentions of attached files in the instructions ──────────────────
// "@Tabela de preços": names may contain spaces, so a mention is resolved against
// the names actually attached (longest first), never by splitting on spaces.
// An "@" only starts a mention at the beginning or after a non-word character, so
// "contato@empresa.com" is never read as one.
const WORD_CHAR = /[\p{L}\p{N}_]/u;
const startsMention = (text, at) => text[at] === '@' && (at === 0 || !WORD_CHAR.test(text[at - 1]));
export const mentionText = name => '@' + String(name || '').trim();

// The "@query" being typed right before the caret, or null.
export function mentionQuery(text, caret) {
  const value = String(text || '');
  const end = Math.max(0, Math.min(caret ?? value.length, value.length));
  const line = value.slice(0, end).lastIndexOf('\n') + 1;
  for (let at = end - 1; at >= line && end - at <= 61; at--) {
    if (value[at] !== '@') continue;
    if (!startsMention(value, at)) return null;
    return {start: at, query: value.slice(at + 1, end)};
  }
  return null;
}

// Attachments matching what was typed after "@": name starts with it first, then contains it.
export function filterAttachments(items, query) {
  const q = foldName(query);
  const list = (Array.isArray(items) ? items : []).filter(item => String(item?.name || '').trim());
  if (!q) return list;
  const starts = list.filter(item => foldName(item.name).startsWith(q));
  const words = list.filter(item => !starts.includes(item) && foldName(item.name).split(' ').some(word => word.startsWith(q)));
  const contains = list.filter(item => !starts.includes(item) && !words.includes(item) && foldName(item.name).includes(q));
  return [...starts, ...words, ...contains];
}

// Replace text[start..caret) with "@Name " and return the new text and caret.
export function applyMention(text, start, caret, name) {
  const value = String(text || '');
  const before = value.slice(0, start), after = value.slice(caret);
  const lead = before && !/\s$/.test(before) ? ' ' : '';
  const insert = lead + mentionText(name) + (/^[\s.,;:!?)]/.test(after) ? '' : ' ');
  return {text: before + insert + after, caret: before.length + insert.length};
}

// Mentions in the text: [{start, end, name}] for attached names, [{start, word}] for the rest.
export function scanMentions(text, items) {
  const value = String(text || '');
  const names = (Array.isArray(items) ? items : []).map(item => String(item?.name || '').trim()).filter(Boolean)
    .sort((a, b) => b.length - a.length);
  const found = [], unknown = [];
  for (let at = value.indexOf('@'); at !== -1; at = value.indexOf('@', at + 1)) {
    if (!startsMention(value, at)) continue;
    const name = names.find(candidate => {
      const end = at + 1 + candidate.length;
      return foldName(value.slice(at + 1, end)) === foldName(candidate) && (end >= value.length || !WORD_CHAR.test(value[end]));
    });
    if (name) { found.push({start: at, end: at + 1 + name.length, name}); continue; }
    const word = (value.slice(at + 1).match(/^[\p{L}\p{N}_-]+/u) || [''])[0];
    if (word) unknown.push({start: at, word});
  }
  return {found, unknown};
}
export const mentionedNames = (text, items) => [...new Map(scanMentions(text, items).found.map(m => [foldName(m.name), m.name])).values()];
export const unknownMentions = (text, items) => [...new Set(scanMentions(text, items).unknown.map(m => m.word))];

// Keep mentions pointing to a file after it is renamed.
export function renameMentions(text, items, oldName, newName) {
  const value = String(text || '');
  if (!String(oldName || '').trim() || !String(newName || '').trim()) return value;
  const mentions = scanMentions(value, items).found.filter(m => foldName(m.name) === foldName(oldName));
  let out = value;
  for (const m of mentions.reverse()) out = out.slice(0, m.start) + mentionText(newName) + out.slice(m.end);
  return out;
}
