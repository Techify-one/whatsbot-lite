import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import nav from '../../utils/navigation.js';
import { actionLabel, taskLabels } from '../../utils/intentsLogic.js';
import { ClassificationTest, DecisionDialog, TaskDialog } from './Activity.js';
import { Editor } from './Editor.js';
import { api, Confirm, html, Link, LoadError, Pagination, plainClick, Skeleton, useResource } from './parts.js';
import { ColumnsMenu, Popup, Table, useColumns } from './Table.js';
import { decisionStatus, DECISION_LABELS, filterRows, formatDate, formatNumber, formatPercent, intentType, pageRows, PATH, POLICIES, readState, taskLabel, taskName, taskState, TYPES, urlFor, VIEWS } from './state.js';

const settingsPath = '/painel?aba=modelos-midia#intent-model';
const currentUrl = () => location.pathname + location.search + location.hash;
const badge = (text, tone = '') => html`<span class=${`is-badge ${tone}`}>${text}</span>`;
const clip = value => html`<span class="is-clip" title=${value || undefined}>${value || '—'}</span>`;
const first = (key, label, value, width = 192) => ({ key, label, width, min: 145, pinned: true, sort: value, render: r => clip(value(r)) });
const dateColumn = (key, label, hidden = false) => ({ key, label, width: 164, sort: true, hidden, render: r => formatDate(r[key]) });
const stateColumn = (sort, render, width = 140) => ({ key: 'estado', label: 'Situação', width, sort, render });

function listColumns(view, tools, names) {
  if (view === 'tasks') return [
    first('name', 'Intenção', taskName),
    stateColumn(taskLabel, row => badge(row.payload?.outcome_unknown ? 'Resultado incerto' : taskLabel(row), row.payload?.outcome_unknown || taskState(row) === 'waiting_owner' ? 'is-warn' : taskState(row) === 'failed' ? 'is-danger' : ''), 184),
    { key: 'phone', label: 'Conversa', width: 152, sort: true, render: row => clip(row.phone) },
    dateColumn('created_at', 'Início'), dateColumn('updated_at', 'Última atualização', true), dateColumn('expires_at', 'Vencimento', true),
  ];
  if (view === 'decisions') {
    const name = row => names[row.details?.intent_id] || row.details?.intent_id || '—';
    return [first('name', 'Intenção', name),
      stateColumn(row => DECISION_LABELS[decisionStatus(row)], row => badge(DECISION_LABELS[decisionStatus(row)], decisionStatus(row) === 'falha' ? 'is-danger' : ''), 172),
      dateColumn('created_at', 'Data e hora'),
      { key: 'confidence', label: 'Confiança', width: 105, numeric: true, sort: row => row.details?.confidence ?? -1, render: row => formatPercent(row.details?.confidence) },
      { key: 'phone', label: 'Conversa', width: 152, hidden: true, sort: row => row.details?.phone, render: row => clip(row.details?.phone) },
    ];
  }
  const response = row => intentType(row) === 'text' ? row.response_text : actionLabel(row, tools);
  const scope = row => row.allow_all_contacts ? 'Todos os individuais' : `${formatNumber(row.contacts?.length || 0)} contatos`;
  return [
    { ...first('name', 'Intenção', row => row.name), render: row => html`<span class="is-clip" title=${[row.name, row.description].filter(Boolean).join('\n')}>${row.name}</span>` },
    { key: 'type', label: 'Tipo de ação', width: 134, sort: row => TYPES[intentType(row)], render: row => badge(TYPES[intentType(row)]) },
    stateColumn(row => row.enabled ? 1 : 0, row => badge(row.enabled ? 'Ativa' : 'Inativa', row.enabled ? 'is-positive' : ''), 105),
    { key: 'action', label: 'Resposta ou ferramenta', width: 240, hidden: true, sort: response, render: row => clip(response(row)) },
    { key: 'description', label: 'Quando reconhecer', width: 240, hidden: true, sort: true, render: row => clip(row.description) },
    { key: 'policy', label: 'Início da tarefa', width: 216, hidden: true, sort: row => POLICIES[row.policy], render: row => clip(POLICIES[row.policy]) },
    { key: 'scope', label: 'Conversas autorizadas', width: 186, hidden: true, sort: scope, render: row => clip(scope(row) + (row.allow_groups ? ` e ${formatNumber(row.groups?.length || 0)} grupos` : '')) },
    { key: 'timeout_seconds', label: 'Prazo máximo', width: 134, hidden: true, numeric: true, sort: true, render: row => row.timeout_seconds ? `${formatNumber(row.timeout_seconds)} s` : 'Sem limite' },
  ];
}

function Filter({ label, value, options, change, className = '' }) {
  return html`<label class=${'is-filter ' + className}><span>${label}</span><select aria-label=${label} class=${value ? 'is-active' : ''} value=${value} onChange=${e => change(e.target.value)}>
    <option value="">${label}</option>${Object.entries(options).map(([key, text]) => html`<option key=${key} value=${key}>${text}</option>`)}</select></label>`;
}

function usePreference(key, initial) {
  const [current, set] = useState(() => { try { return localStorage.getItem(key) || initial; } catch { return initial; } });
  return [current, value => { set(value); try { localStorage.setItem(key, value); } catch {} }];
}

function Listing({ state, go, update, catalog, names, tools, heading, setNotice, density, setDensity, counters, setCounters, scrollTop }) {
  const view = state.vista;
  const viewPath = view === 'tasks' ? '/tasks' : view === 'decisions' ? '/decisions' : null;
  const secondary = useResource(viewPath);
  const source = view === 'list' ? catalog : secondary;
  const [confirmation, confirm] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const operation = useRef(false), toolbar = useRef(null), card = useRef(null);
  const rows = source.value || [];
  const specs = useMemo(() => listColumns(view, tools, names), [view, tools, names]);
  const columns = useColumns(`intents-standard.${view}`, specs);
  const statusOptions = view === 'tasks' ? taskLabels : view === 'decisions' ? DECISION_LABELS : { ativas: 'Ativas', inativas: 'Inativas' };
  const activeFilters = [state.situacao, view === 'list' && state.tipo, view === 'list' && state.inicio].filter(Boolean).length;
  const clear = () => update({ q: '', situacao: '', tipo: '', inicio: '', pagina: 1 });
  const clearFilters = () => update({ situacao: '', tipo: '', inicio: '', pagina: 1 });
  const filter = (key, value) => update({ [key]: value, pagina: 1 });
  const filtered = filterRows(rows, state, tools, names);
  const { rows: visible, page, pages, start } = pageRows(filtered, specs, state);
  const hrefFor = row => urlFor({ ...state, ...(view === 'list' ? { intent: row.id } : view === 'tasks' ? { tarefa: row.id } : { decisao: row.id }) });
  const detailKey = view === 'tasks' ? 'tarefa' : 'decisao';
  const detailId = view !== 'list' && state[detailKey];
  const detail = detailId && rows.find(row => String(row.id) === detailId);
  const closeDetail = () => {
    if (history.state?.intentsDetail) history.back();
    else update({ [detailKey]: '' });
  };
  useLayoutEffect(() => {
    const el = toolbar.current;
    const observer = new ResizeObserver(() => card.current?.style.setProperty('--is-toolbar-height', el.offsetHeight + 'px'));
    observer.observe(el);
    card.current?.style.setProperty('--is-toolbar-height', el.offsetHeight + 'px');
    return () => observer.disconnect();
  }, []);

  async function changeIntent() {
    if (operation.current || !confirmation) return;
    const { row, remove } = confirmation;
    operation.current = true; setBusy(true); setError('');
    try {
      const saved = await api('/' + encodeURIComponent(row.id), remove ? 'DELETE' : 'PUT', remove ? undefined : { enabled: !row.enabled });
      catalog.setValue(current => remove ? current.filter(r => r.id !== row.id) : current.map(r => r.id === row.id ? saved : r));
      catalog.retry(); confirm(null);
      setNotice(remove ? 'Intenção excluída.' : row.enabled ? 'Intenção desativada.' : 'Intenção ativada.');
    } catch (err) { setError(err.message); }
    finally { operation.current = false; setBusy(false); }
  }
  const rowActions = view === 'list' ? row => html`<${Popup} label="⋯" className="is-row-popup" panelLabel=${'Ações de ' + row.name}>${close => html`
    <button type="button" onClick=${() => { close(true); setError(''); confirm({ row, remove: false }); }}>${row.enabled ? 'Desativar' : 'Ativar'}</button>
    <button type="button" class="is-danger" onClick=${() => { close(true); setError(''); confirm({ row, remove: true }); }}>Excluir</button>`}</${Popup}>` : null;
  const statusFilter = (className, label) => html`<${Filter} className=${className} label=${label} value=${state.situacao} options=${statusOptions} change=${value => filter('situacao', value)} />`;
  const typeFilter = (className, label) => html`<${Filter} className=${className} label=${label} value=${state.tipo} options=${TYPES} change=${value => filter('tipo', value)} />`;
  const count = rows.length;
  return html`<section class="is-list-card" ref=${card} aria-label=${VIEWS[view]}>
    <header class="is-toolbar" ref=${toolbar}>
      <div class="is-topline">${heading}
        <input class="is-search" type="search" aria-label=${'Buscar em ' + VIEWS[view]} placeholder="Buscar…" value=${state.q} onInput=${e => filter('q', e.target.value)} />
        ${statusFilter('is-quick-filter', 'Situação')}${view === 'list' && typeFilter('is-quick-filter', 'Tipo de ação')}
        <div class="is-tools">
          <${Popup} label=${'Filtros' + (activeFilters ? ` (${activeFilters})` : '')} active=${activeFilters > 0}>${() => html`
            <div class="is-popover-head"><strong>Filtros</strong><button type="button" disabled=${!activeFilters} onClick=${clearFilters}>Limpar</button></div>
            ${statusFilter('is-small-filter', 'Situação')}${view === 'list' && html`${typeFilter('is-small-filter', 'Tipo de ação')}<${Filter} label="Início da tarefa" value=${state.inicio} options=${POLICIES} change=${value => filter('inicio', value)} />`}`}</${Popup}>
          <${ColumnsMenu} columns=${columns} />
          <button type="button" aria-pressed=${density === 'roomy'} title="Alternar densidade da tabela" onClick=${() => setDensity(density === 'roomy' ? 'compact' : 'roomy')}>${density === 'roomy' ? 'Confortável' : 'Compacto'}</button>
          <button type="button" aria-pressed=${counters === 'on'} aria-label="Mostrar contadores" title="Mostrar contadores" onClick=${() => setCounters(counters === 'on' ? 'off' : 'on')}><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/>${counters !== 'on' && html`<path d="M3 3l18 18"/>`}</svg></button>
        </div>
        ${view === 'list' ? html`<${Link} href=${urlFor({ ...state, intent: 'novo' })} go=${go} class="is-button is-primary">+ Nova intenção</${Link}>` : html`<button type="button" disabled=${source.pending} onClick=${source.retry}>Atualizar</button>`}
        ${counters === 'on' && html`<p class="is-counts" aria-live="polite">${formatNumber(count)} ${count === 1 ? 'registro' : 'registros'}${view === 'list' ? ` · ${formatNumber(rows.filter(row => row.enabled).length)} ativas` : ''}</p>`}
      </div>
    </header>
    ${source.error && html`<${LoadError} error=${source.error} retry=${source.retry} />`}
    ${source.value === null && source.pending ? html`<${Skeleton} columns=${columns.visible.length} />` : source.value !== null && visible.length === 0 ? html`<div class="is-empty">
      <p>${state.q || activeFilters ? 'Nada encontrado com esses filtros.' : view === 'list' ? 'Nenhuma intenção cadastrada.' : view === 'tasks' ? 'Nenhuma tarefa registrada.' : 'Nenhuma decisão registrada.'}</p>
      ${state.q || activeFilters ? html`<button type="button" onClick=${clear}>Limpar filtros</button>` : view === 'list' ? html`<${Link} href=${urlFor({ ...state, intent: 'novo' })} go=${go} class="is-button is-primary">Nova intenção</${Link}>` : null}
    </div>` : visible.length > 0 && html`<div class="is-table-box"><${Table} columns=${columns} rows=${visible} state=${state} update=${patch => { update(patch); scrollTop(); }} go=${go} hrefFor=${hrefFor} actions=${rowActions} caption=${VIEWS[view]} /></div>`}
    ${source.value !== null && html`<${Pagination} count=${filtered.length} start=${start} page=${page} pages=${pages} size=${state.tamanho} update=${patch => { update(patch); scrollTop(); }} />`}
    ${confirmation && html`<${Confirm} title=${`${confirmation.remove ? 'Excluir' : confirmation.row.enabled ? 'Desativar' : 'Ativar'} ${confirmation.row.name}?`}
      text=${confirmation.remove ? 'Remove esta intenção do atendimento e apaga os anexos que não estiverem em uso. As tarefas em aberto são canceladas, exceto as que ainda precisam de conferência na integração. O histórico é mantido. Não dá para restaurar a intenção.' : confirmation.row.enabled ? 'A intenção não poderá iniciar novas tarefas. Tarefas em aberto perdem a autorização; resultados incertos continuam aguardando conferência.' : 'A intenção poderá iniciar tarefas quando a detecção estiver ligada, seguindo as permissões cadastradas.'}
      verb=${confirmation.remove ? 'Excluir' : confirmation.row.enabled ? 'Desativar' : 'Ativar'} waiting=${confirmation.remove ? 'Excluindo…' : confirmation.row.enabled ? 'Desativando…' : 'Ativando…'}
      danger=${confirmation.remove || confirmation.row.enabled} busy=${busy} error=${error} close=${() => confirm(null)} submit=${changeIntent} />`}
    ${detail && view === 'tasks' && html`<${TaskDialog} key=${detail.id} task=${detail} close=${closeDetail} onUpdate=${next => {
      source.setValue(current => current.map(row => row.id === next.id ? { ...row, ...next } : row)); source.retry(); setNotice('Tarefa atualizada.');
    }} />`}
    ${detail && view === 'decisions' && html`<${DecisionDialog} key=${detail.id} entry=${detail} names=${names} close=${closeDetail} settingsLink=${{ href: settingsPath, go }} />`}
    ${detailId && !detail && source.value !== null && !source.pending && html`<p role="status" class="is-load-error">Registro não encontrado no histórico recente. <button type="button" onClick=${closeDetail}>Fechar</button></p>`}
  </section>`;
}

const emptyTools = [];
export default function Screen({ registerNavigation, onBack }) {
  const [state, setState] = useState(() => readState(location.search, location.pathname));
  const [notice, setNotice] = useState('');
  const [leave, setLeave] = useState(null);
  const [density, setDensity] = usePreference('whatsbot.intents-standard.density', 'compact');
  const [counters, setCounters] = usePreference('whatsbot.intents-standard.counters', 'off');
  const guard = useRef(null), url = useRef(currentUrl()), root = useRef(null), skipUnload = useRef(false);
  const editorEntryRef = useRef(history.state?.intentsDetail === true), editorAnchor = useRef(null);
  const newItem = useRef(null), focused = useRef(null);
  const catalog = useResource('');
  const toolsResource = useResource(state.vista === 'list' || state.intent ? '/tools' : null);
  const tools = toolsResource.value || emptyTools;
  const names = useMemo(() => Object.fromEntries((catalog.value || []).map(row => [row.id, row.name])), [catalog.value]);
  const registerGuard = useCallback(fn => { guard.current = fn; return () => { if (guard.current === fn) guard.current = null; }; }, []);
  function scrollTop() { const main = root.current?.closest('main'); if (main) main.scrollTop = 0; }
  function sync() {
    url.current = currentUrl(); editorEntryRef.current = history.state?.intentsDetail === true;
    setState(readState(location.search, location.pathname));
  }
  function guardNavigation(continueTo) {
    const form = guard.current?.();
    if (form?.busy || form?.uploading) return;
    if (form?.dirty) setLeave(() => continueTo);
    else continueTo();
  }
  useEffect(() => registerNavigation(guardNavigation), [registerNavigation]);
  useEffect(() => {
    function beforeUnload(e) {
      const form = guard.current?.();
      if (!skipUnload.current && (form?.dirty || form?.busy || form?.uploading)) { e.preventDefault(); e.returnValue = ''; }
    }
    function pop(e) {
      const form = guard.current?.();
      const old = url.current;
      const next = currentUrl();
      if (next !== old && (form?.dirty || form?.busy || form?.uploading)) {
        e.stopImmediatePropagation();
        // popstate is not cancellable. Restore the editor entry before asking;
        // the browser Back can then be replayed after explicit discard.
        nav.push(old);
        if (editorEntryRef.current) history.replaceState({ ...history.state, intentsDetail: true }, '', old);
        if (!form.busy && !form.uploading) setLeave(() => () => { guard.current = null; history.back(); });
        return;
      }
      if (location.pathname.startsWith(PATH)) sync();
    }
    addEventListener('popstate', pop, true);
    addEventListener('beforeunload', beforeUnload);
    return () => { removeEventListener('popstate', pop, true); removeEventListener('beforeunload', beforeUnload); };
  }, []);
  function go(href) {
    if (href === currentUrl()) return;
    guardNavigation(() => {
      if (href === '/') { onBack(); return; }
      if (href !== PATH && !href.startsWith(PATH + '?') && !href.startsWith(PATH + '/')) {
        skipUnload.current = true; location.assign(href); return;
      }
      const nextUrl = new URL(href, location.origin);
      const next = readState(nextUrl.search, nextUrl.pathname);
      if (next.intent && !state.intent) {
        editorAnchor.current = document.activeElement?.closest('a[href]')?.getAttribute('href') || href;
        focused.current = document.activeElement;
      }
      nav.push(href);
      if (next.tarefa || next.decisao || next.intent) history.replaceState({ ...history.state, intentsDetail: true }, '', href);
      sync();
      if (next.vista !== state.vista || next.intent !== state.intent) scrollTop();
    });
  }
  function update(patch) { nav.keepState(urlFor({ ...state, ...patch })); sync(); }
  function backFromEditor() {
    guardNavigation(() => {
      if (history.state?.intentsDetail) history.back();
      else { update({ intent: '' }); scrollTop(); }
    });
  }
  useEffect(() => {
    if (!state.intent) {
      newItem.current = null;
      const previous = focused.current?.isConnected ? focused.current : [...(root.current?.querySelectorAll('a[href]') || [])].find(a => a.getAttribute('href') === editorAnchor.current);
      previous?.focus({ preventScroll: true });
      focused.current = null; editorAnchor.current = null;
    }
  }, [state.intent]);
  const back = urlFor({ ...state, intent: '' });
  const initial = state.intent === 'novo' ? {} : catalog.value?.find(row => row.id === state.intent);
  const heading = html`<${Link} href="/" go=${go} class="is-button is-tool" aria-label="Voltar às conversas">‹</${Link}><h1>${VIEWS[state.vista]}</h1>`;
  return html`<div class=${`is-screen ${density === 'roomy' ? 'is-roomy' : ''}`} ref=${root} onClick=${e => {
    // Shared editor controls can link out; keep the same discard check for those links.
    const a = e.target.closest('a[href]');
    if (a && a.origin === location.origin && (!a.target || a.target === '_self') && plainClick(e)) { e.preventDefault(); go(a.getAttribute('href')); }
  }}>
    ${!state.intent && html`<nav class="is-navigation" aria-label="Área de intenções">
      ${Object.entries(VIEWS).map(([key, label]) => html`<${Link} key=${key} href=${urlFor({ vista: key })} go=${go} aria-current=${state.vista === key ? 'page' : undefined}>${label}</${Link}>`)}
      <${Link} href="/intents" go=${go} class="is-compare">Versão atual</${Link}>
    </nav>`}
    ${notice && !state.intent && html`<p class="is-notice" role="status">${notice}<button type="button" aria-label="Dispensar aviso" onClick=${() => setNotice('')}>×</button></p>`}
    ${state.intent ? initial ? html`<${Editor} key=${state.intent === newItem.current ? 'novo' : state.intent} initial=${initial} tools=${tools} toolsResource=${toolsResource} registerGuard=${registerGuard} back=${back} go=${href => href === back ? backFromEditor() : go(href)} onSaved=${saved => {
      catalog.setValue(current => [...(current || []).filter(row => row.id !== saved.id), saved]);
      if (state.intent === 'novo') { newItem.current = saved.id; update({ intent: saved.id }); }
      catalog.retry();
    }} />` : html`<div class="is-stack"><${Link} href=${back} go=${backFromEditor} class="is-button is-tool">‹ Intenções</${Link}>
      ${catalog.error ? html`<${LoadError} error=${catalog.error} retry=${catalog.retry} />` : catalog.pending ? html`<${Skeleton} />` : html`<p role="alert" class="is-load-error">Intenção não encontrada. Ela pode ter sido excluída.</p>`}</div>`
    : state.vista === 'test' ? html`<div><header class="is-toolbar"><div class="is-topline">${heading}</div></header><${ClassificationTest} names=${names} /></div>`
    : html`<${Listing} key=${state.vista} state=${state} go=${go} update=${update} catalog=${catalog} names=${names} tools=${tools} heading=${heading} setNotice=${setNotice} density=${density} setDensity=${setDensity} counters=${counters} setCounters=${setCounters} scrollTop=${scrollTop} />`}
    ${leave && html`<${Confirm} title="Descartar alterações?" text="As mudanças nesta intenção ainda não foram salvas." verb="Descartar" danger cancelLabel="Continuar editando" close=${() => setLeave(null)} submit=${() => { const next = leave; setLeave(null); guard.current = null; next(); }} />`}
  </div>`;
}
