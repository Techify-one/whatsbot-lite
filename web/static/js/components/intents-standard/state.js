import { actionLabel, foldName, taskLabels } from '../../utils/intentsLogic.js';
import { sortRows } from '../../utils/tableLayout.js';

export const PATH = '/intents/padrao';
export const VIEWS = { list: 'Intenções', test: 'Teste de classificação', tasks: 'Tarefas e aprovações', decisions: 'Decisões' };
export const TYPES = { text: 'Instruções', tool: 'Ferramenta', plugin: 'Plugin' };
export const POLICIES = { automatic: 'Iniciar automaticamente', contact_confirmation: 'Pedir confirmação ao contato', owner_approval: 'Pedir minha aprovação', deny: 'Não executar' };
export const TASK_ACTIONS = { approve: 'Aprovar', pause: 'Pausar', transfer: 'Transferir para humano', cancel: 'Cancelar tarefa' };
export const PAGE_SIZES = [25, 50, 100];
const defaults = { vista: 'list', q: '', situacao: '', tipo: '', inicio: '', sort: '', dir: 'desc', pagina: 1, tamanho: 25, intent: '', tarefa: '', decisao: '' };

export function readState(search, pathname = PATH) {
  const p = new URLSearchParams(search);
  const state = { ...defaults };
  for (const key of Object.keys(defaults)) if (p.has(key)) state[key] = p.get(key);
  if (!Object.hasOwn(VIEWS, state.vista)) state.vista = defaults.vista;
  state.pagina = /^[1-9]\d{0,7}$/.test(state.pagina) ? Number(state.pagina) : 1;
  state.tamanho = PAGE_SIZES.includes(Number(state.tamanho)) ? Number(state.tamanho) : 25;
  state.dir = state.sort && state.dir === 'asc' ? 'asc' : 'desc';
  const edit = pathname.match(/^\/intents\/padrao\/([a-z][a-z0-9_]{0,99})\/edit$/);
  state.intent = edit ? edit[1] : '';
  return state;
}

export function urlFor(state = {}) {
  const p = new URLSearchParams();
  for (const [key, def] of Object.entries(defaults)) {
    if (key !== 'intent' && state[key] !== undefined && state[key] !== def && state[key] !== '' && (key !== 'dir' || state.sort)) p.set(key, state[key]);
  }
  return PATH + (state.intent ? `/${encodeURIComponent(state.intent)}/edit` : '') + (p.size ? '?' + p : '');
}

export function nextSort(state, key) {
  if (state.sort !== key) return { sort: key, dir: 'desc', pagina: 1 };
  if (state.dir === 'desc') return { sort: key, dir: 'asc', pagina: 1 };
  return { sort: '', dir: 'desc', pagina: 1 };
}

export function pageRows(rows, columns, state) {
  const sorted = sortRows(rows, columns, { key: state.sort, dir: state.dir });
  const pages = Math.max(1, Math.ceil(rows.length / state.tamanho));
  const page = Math.min(state.pagina, pages);
  const start = (page - 1) * state.tamanho;
  return { rows: sorted.slice(start, start + state.tamanho), page, pages, start };
}

export const intentType = intent => TYPES[intent.action_type] ? intent.action_type : 'tool';
export const taskState = task => task.status || task.state;
export const taskLabel = task => taskLabels[taskState(task)] || taskState(task) || '—';
export const taskName = task => task.intent_name || task.payload?.intent?.name || task.intent_id;
export const decisionStatus = entry => entry.event === 'classification_failed' ? 'falha' : entry.details?.intent_id ? 'reconhecida' : 'sem-intencao';
export const DECISION_LABELS = { falha: 'Falhou', reconhecida: 'Intenção identificada', 'sem-intencao': 'Sem intenção' };
const reasons = {
  no_intentions_in_contact_scope: 'Nenhuma intenção autorizada para essa conversa.',
  no_match: 'Nenhuma intenção correspondeu à mensagem.',
  below_threshold: 'A confiança ficou abaixo do mínimo.',
  ambiguous: 'A mensagem pode corresponder a mais de uma intenção.',
  not_actionable: 'A mensagem não trouxe um pedido que inicie uma tarefa.',
  matched: 'A mensagem correspondeu a uma intenção.',
  unknown_intent: 'O classificador retornou uma intenção não reconhecida.',
  provider_refused_or_invalid_type: 'O classificador não conseguiu avaliar a mensagem.',
};
export const reasonLabel = reason => reasons[reason] || reason;

const terminal = new Set(['completed', 'cancelled', 'expired', 'transferred', 'failed']);
export function allowedTaskActions(task) {
  const state = taskState(task);
  if (terminal.has(state)) return [];
  if (task.payload?.outcome_unknown) return ['transfer', 'cancel'];
  return [
    ...(['waiting_owner', 'paused'].includes(state) ? ['approve'] : []),
    ...(state === 'paused' ? [] : ['pause']), 'transfer', 'cancel',
  ];
}

export function filterRows(rows, state, tools = [], names = {}) {
  const query = foldName(state.q);
  const matches = (...texts) => !query || foldName(texts.join(' ')).includes(query);
  return rows.filter(row => {
    if (state.vista === 'tasks') return (!state.situacao || taskState(row) === state.situacao) && matches(taskName(row), row.phone, taskLabel(row));
    if (state.vista === 'decisions') {
      const detail = row.details || {};
      return (!state.situacao || decisionStatus(row) === state.situacao) && matches(names[detail.intent_id], detail.intent_id, detail.phone, reasonLabel(detail.reason));
    }
    return (!state.situacao || (row.enabled ? 'ativas' : 'inativas') === state.situacao) &&
      (!state.tipo || intentType(row) === state.tipo) && (!state.inicio || row.policy === state.inicio) &&
      matches(row.name, row.description, row.response_text, row.instructions, actionLabel(row, tools));
  });
}

const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const number = new Intl.NumberFormat('pt-BR');
const percent = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 });
const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'USD', maximumFractionDigits: 6 });
export const formatDate = value => Number.isFinite(value) && value > 0 ? date.format(value * 1000).replace(',', '') : '—';
export const formatNumber = value => number.format(value);
export const formatPercent = value => Number.isFinite(value) ? percent.format(value) : '—';
export const formatMoney = value => Number.isFinite(value) ? money.format(value) : '—';

export function listEditPayload(draft, saved) {
  // Send only what changed: toggling/renaming must not replace unrelated saved fields.
  return Object.fromEntries(Object.entries(draft).filter(([key, value]) => key !== 'id' && JSON.stringify(value) !== JSON.stringify(saved[key])));
}
