import { useEffect, useRef, useState } from 'preact/hooks';
import { IntentAttachments } from '../IntentAttachments.js';
import { MentionTextarea } from '../MentionTextarea.js';
import { availableTools, editorIntent, foldName, intentId, lines, mentionText, normalizeIntent, renameMentions, unknownMentions } from '../../utils/intentsLogic.js';
import { api, Field, html, Link, LoadError, Select, useResource } from './parts.js';
import { listEditPayload, POLICIES, TYPES } from './state.js';

function Section({ title, children, action }) {
  return html`<section class="is-section"><header><h2>${title}</h2>${action}</header><div class="is-section-body">${children}</div></section>`;
}

function Groups({ draft, change }) {
  const [query, setQuery] = useState('');
  const groups = useResource('/groups');
  const selected = draft.groups || [];
  const known = groups.value || [];
  const all = [...known, ...selected.filter(id => !known.some(group => group.id === id)).map(id => ({ id, name: id }))];
  const visible = all.filter(group => foldName(group.name + ' ' + group.id).includes(foldName(query)));
  return html`<div class="is-stack">
    <${Field} label="Buscar grupo" type="search" value=${query} onChange=${setQuery} />
    ${selected.length > 0 && html`<div class="is-chips" aria-label="Grupos selecionados">${selected.map(id => html`<button key=${id} type="button" onClick=${() => change('groups', selected.filter(item => item !== id))} aria-label=${'Tirar ' + (all.find(g => g.id === id)?.name || id)}>${all.find(g => g.id === id)?.name || id} ×</button>`)}</div>`}
    ${groups.error && html`<${LoadError} error=${groups.error} retry=${groups.retry} />`}
    <div class="is-choices" aria-label="Grupos do WhatsApp" aria-busy=${groups.pending}>
      ${visible.map(group => html`<label key=${group.id}><input type="checkbox" checked=${selected.includes(group.id)} onChange=${e => change('groups', e.target.checked ? [...selected, group.id] : selected.filter(id => id !== group.id))} /> <span>${group.name}</span></label>`)}
    </div>
    ${groups.pending ? html`<p role="status">Consultando grupos…</p>` : visible.length === 0 && !groups.error ? html`<p>${query ? 'Nenhum grupo corresponde à busca.' : 'Nenhum grupo encontrado no WhatsApp conectado.'}</p>` : null}
    ${!groups.error && html`<button type="button" disabled=${groups.pending} onClick=${groups.retry}>Atualizar grupos</button>`}
  </div>`;
}

export function Editor({ initial, tools, toolsResource, registerGuard, back, go, onSaved }) {
  const [baseline, setBaseline] = useState(() => editorIntent(initial));
  const [draft, setDraft] = useState(baseline);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState('');
  const [strips, setStrips] = useState(() => { try { return localStorage.getItem('whatsbot.intents-standard.sections') === 'flat'; } catch { return false; } });
  const [showFiles, setShowFiles] = useState(Boolean(draft.attachments?.length));
  const [showEnding, setShowEnding] = useState(Boolean(draft.success_criteria || draft.cancel_criteria));
  const [advanced, setAdvanced] = useState(false);
  const form = useRef(null), caret = useRef(null), operation = useRef(false), latest = useRef(null);
  const dirty = Object.keys(listEditPayload(draft, baseline)).length > 0;
  latest.current = { dirty, busy, uploading };
  useEffect(() => registerGuard(() => latest.current), [registerGuard]);
  useEffect(() => { form.current?.querySelector('[name="description"]')?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    function shortcut(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        const { dirty, busy, uploading } = latest.current;
        if (dirty && !busy && !uploading && !document.querySelector('.is-screen dialog[open]')) form.current?.requestSubmit();
      }
    }
    addEventListener('keydown', shortcut);
    return () => removeEventListener('keydown', shortcut);
  }, []);

  const key = draft.action_type === 'text' ? 'response_text' : 'instructions';
  const plugins = [...new Set(tools.filter(t => t.plugin_id && t.available !== false).map(t => t.plugin_id))];
  const pluginOptions = { '': 'Selecione um plugin', ...Object.fromEntries(plugins.map(id => [id, id])) };
  if (draft.action_plugin_id && !plugins.includes(draft.action_plugin_id)) pluginOptions[draft.action_plugin_id] = draft.action_plugin_id + ' — indisponível';
  const stray = unknownMentions(draft[key] || '', draft.attachments || []);
  function change(name, value) {
    setDraft(d => ({ ...d, [name]: value }));
    setErrors(current => ({ ...current, [name]: '' }));
    setStatus('');
  }
  function cite(name) {
    const text = draft[key] || '', at = Math.min(caret.current ?? text.length, text.length);
    const before = text.slice(0, at), after = text.slice(at);
    const insertion = (before && !/\s$/.test(before) ? ' ' : '') + mentionText(name) + (after && !/^[\s.,;:!?)]/.test(after) ? ' ' : '');
    change(key, before + insertion + after);
    caret.current = before.length + insertion.length;
  }
  function changeFiles(items) {
    setDraft(d => {
      let { response_text, instructions } = d;
      for (const item of items) {
        const old = d.attachments.find(previous => previous.id === item.id);
        if (!old || old.name === item.name) continue;
        response_text = renameMentions(response_text, d.attachments, old.name, item.name);
        instructions = renameMentions(instructions, d.attachments, old.name, item.name);
      }
      return { ...d, response_text, instructions, attachments: items };
    });
    setStatus('');
  }
  async function save(e) {
    e.preventDefault();
    if (!dirty || operation.current || uploading) return;
    const issues = {};
    if (!draft.description.trim()) issues.description = 'Descreva o que a pessoa pede.';
    if (draft.action_type === 'text' && !draft.response_text.trim()) issues.response_text = 'Escreva as instruções para a tarefa.';
    if (draft.action_type === 'plugin' && !draft.action_plugin_id) issues.action_plugin_id = 'Selecione um plugin.';
    if (draft.action_type === 'tool' && draft.enabled && !draft.tools.length) issues.tools = 'Selecione uma ferramenta para ativar a intenção.';
    if (draft.enabled && !draft.allow_all_contacts && !lines(draft.contacts).some(value => String(value).trim()) && !(draft.allow_groups && draft.groups.length)) issues.contacts = 'Informe contatos ou autorize grupos para ativar a intenção.';
    if (draft.min_confidence === '' || Number(draft.min_confidence) < .5 || Number(draft.min_confidence) > 1) issues.min_confidence = 'Informe um valor entre 0,5 e 1.';
    if (!Number.isInteger(Number(draft.timeout_seconds)) || Number(draft.timeout_seconds) < 0 || Number(draft.timeout_seconds) > 86400) issues.timeout_seconds = 'Informe um número inteiro de 0 a 86.400.';
    setErrors(issues); setError('');
    const first = Object.keys(issues)[0];
    if (first) {
      if (issues.min_confidence || issues.timeout_seconds) setAdvanced(true);
      requestAnimationFrame(() => form.current?.querySelector(`[name="${first}"], [data-field="${first}"] input:not(:disabled), [data-field="${first}"]`)?.focus());
      return;
    }
    operation.current = true; setBusy(true);
    try {
      const name = draft.name.trim() || draft.description.trim().split('\n')[0].slice(0, 120);
      const data = normalizeIntent({ ...draft, name, id: draft.id || intentId(name) });
      const saved = draft.id ? await api('/' + encodeURIComponent(draft.id), 'PUT', listEditPayload(data, baseline)) : await api('', 'POST', data);
      const record = editorIntent(saved);
      setBaseline(record); setDraft(record); setStatus('Intenção salva.');
      onSaved(saved);
    } catch (err) { setError(err.message); }
    finally { operation.current = false; setBusy(false); }
  }
  const input = (field, label, props = {}) => html`<${Field} name=${field} label=${label} value=${draft[field]} onChange=${value => change(field, value)} error=${errors[field]} ...${props} />`;
  function toggleSections() {
    try { localStorage.setItem('whatsbot.intents-standard.sections', strips ? 'boxes' : 'flat'); } catch {}
    setStrips(!strips);
  }
  return html`<form ref=${form} class="is-editor" onSubmit=${save} noValidate>
    <header class="is-toolbar is-editor-bar"><div class="is-topline">
      <${Link} href=${back} go=${go} class="is-button is-tool">‹ Intenções</${Link}>
      <h1 title=${baseline.name || undefined}>${baseline.id ? baseline.name : 'Nova intenção'}</h1>
      <button type="button" class="is-tool" aria-pressed=${!strips} onClick=${toggleSections}>Caixas</button>
      <button type="submit" class="is-primary" disabled=${!dirty || busy || uploading}>${busy ? 'Salvando…' : 'Salvar'}</button>
    </div><div class="is-edit-status" role="status">${uploading ? 'Enviando arquivos…' : dirty ? 'Alterações não salvas · Ctrl+S salva' : status || 'Tudo salvo'}</div></header>
    ${error && html`<p role="alert" class="is-load-error">${error}</p>`}
    <fieldset disabled=${busy} class=${'is-edit-grid' + (strips ? ' is-flat' : '')}>
      <div class="is-stack">
        <${Section} title="Quando reconhecer" action=${html`<label class="is-check"><input type="checkbox" checked=${draft.enabled} onChange=${e => change('enabled', e.target.checked)} /> Intenção ativa</label>`}>
          ${input('description', 'O que a pessoa pede?', { multiline: true, rows: 4, maxlength: 3000, required: true })}
          ${input('name', 'Nome na lista (opcional)', { class: 'is-name-width', maxlength: 120 })}
        </${Section}>
        <${Section} title="Permissões e início">
          <div class="is-field-grid">
            <${Select} label="Quem pode usar?" value=${draft.allow_all_contacts ? 'all' : 'selected'} options=${{ selected: 'Somente contatos autorizados', all: 'Todos os contatos individuais' }} onChange=${v => change('allow_all_contacts', v === 'all')} />
            <${Select} label="Ao reconhecer o pedido" value=${draft.policy} options=${POLICIES} onChange=${v => change('policy', v)} />
          </div>
          ${!draft.allow_all_contacts && input('contacts', 'Contatos autorizados (um número por linha)', { multiline: true, class: 'is-name-width' })}
          <label class="is-check"><input type="checkbox" checked=${draft.allow_groups} onChange=${e => change('allow_groups', e.target.checked)} /> Permitir em grupos autorizados</label>
          ${draft.allow_groups && html`<${Groups} draft=${draft} change=${change} />`}
        </${Section}>
        <${Section} title="Encerramento" action=${!showEnding && html`<button type="button" onClick=${() => setShowEnding(true)}>Personalizar</button>`}>
          ${showEnding ? html`${input('success_criteria', 'Quando a tarefa está concluída?', { multiline: true })}${input('cancel_criteria', 'Quando cancelar ou passar para uma pessoa?', { multiline: true })}` : html`<p class="is-muted">Usa as regras padrão de conclusão, cancelamento e transferência.</p>`}
        </${Section}>
      </div>
      <div class="is-stack">
        <${Section} title="Como responder">
          <div class="is-modes" role="group" aria-label="Tipo de ação">${Object.entries(TYPES).map(([type, label]) => html`<button key=${type} type="button" aria-pressed=${draft.action_type === type} onClick=${() => { if (type !== draft.action_type) { caret.current = null; setDraft(d => ({ ...d, action_type: type, tools: [], tool_parameters: {}, required_capabilities: [], action_plugin_id: null })); setErrors({}); } }}>${label}</button>`)}</div>
          ${draft.action_type !== 'text' && toolsResource.error && html`<${LoadError} error=${toolsResource.error} retry=${toolsResource.retry} />`}
          ${draft.action_type === 'plugin' && html`<${Select} name="action_plugin_id" label="Plugin" value=${draft.action_plugin_id || ''} options=${pluginOptions} error=${errors.action_plugin_id} onChange=${id => setDraft(d => ({ ...d, action_plugin_id: id, tools: tools.filter(t => t.plugin_id === id && t.available !== false).map(t => t.name), tool_parameters: {} }))} />`}
          ${draft.action_type === 'tool' && html`<div class="is-choices" data-field="tools" tabindex="-1" role="group" aria-label="Escolher ferramentas">${availableTools(tools, draft.tools).map(tool => html`<label key=${tool.name}><input type="checkbox" checked=${draft.tools.includes(tool.name)} disabled=${tool.available === false && !draft.tools.includes(tool.name)} onChange=${e => change('tools', e.target.checked ? [...draft.tools, tool.name] : draft.tools.filter(name => name !== tool.name))} /> <span>${tool.label || tool.name}<small>${tool.plugin_id || 'Sistema'}${tool.available === false ? ' — indisponível' : ''}</small></span></label>`)}</div>`}
          ${draft.action_type !== 'text' && !tools.length && !toolsResource.error && html`<p>${toolsResource.pending ? 'Carregando ferramentas…' : html`Nenhuma ferramenta disponível. <a href="/plugins">Gerenciar plugins</a>.`}</p>`}
          ${draft.action_type === 'plugin' && draft.action_plugin_id && html`<p class="is-muted">${tools.filter(t => t.plugin_id === draft.action_plugin_id && t.available !== false).map(t => t.label || t.name).join(', ') || 'Plugin indisponível.'}</p>`}
          ${errors.tools && html`<p class="is-error-text">${errors.tools}</p>`}
          <div class="is-mention-field"><${MentionTextarea} name=${key} aria-invalid=${errors[key] ? 'true' : undefined} label=${draft.action_type === 'text' ? 'Instruções do que deve ser feito' : 'Instruções para a tarefa (opcional)'} value=${draft[key]} onChange=${v => change(key, v)} items=${draft.attachments} onCaret=${at => { caret.current = at; }} rows="5" maxlength="6000" /></div>
          ${errors[key] && html`<p class="is-error-text">${errors[key]}</p>`}
          ${stray.length > 0 && html`<p class="is-attention">Não são arquivos anexados: ${stray.map(name => '@' + name).join(', ')}.</p>`}
          ${draft.action_type !== 'text' && html`<p class="is-muted">Ações que alteram dados exigem sua aprovação dos detalhes.</p>`}
        </${Section}>
        <${Section} title=${showFiles ? 'Anexos' : 'Arquivos para enviar'} action=${!showFiles && html`<button type="button" onClick=${() => setShowFiles(true)}>Adicionar</button>`}>
          ${showFiles ? html`<${IntentAttachments} items=${draft.attachments} disabled=${busy} onChange=${changeFiles} onCite=${cite} onUploadState=${setUploading} />` : html`<p class="is-muted">Sem arquivos.</p>`}
        </${Section}>
        <${Section} title="Opções avançadas" action=${html`<button type="button" aria-expanded=${advanced} onClick=${() => setAdvanced(!advanced)}>${advanced ? 'Recolher' : 'Mostrar'}</button>`}>
          ${advanced ? html`<div class="is-field-grid">
            ${input('timeout_seconds', 'Duração (segundos; 0 = sem limite)', { type: 'number', min: 0, max: 86400, class: 'is-number-width' })}
            ${input('min_confidence', 'Confiança mínima (0,5 a 1)', { type: 'number', min: 0.5, max: 1, step: 0.01, class: 'is-number-width' })}
          </div>
          ${input('positive_examples', 'Exemplos positivos (um por linha)', { multiline: true, rows: 2 })}
          ${input('negative_examples', 'Exemplos negativos (um por linha)', { multiline: true, rows: 2 })}
          ${input('required_data', 'Dados para concluir a tarefa (um por linha)', { multiline: true, rows: 2 })}
          ${draft.id && html`<p class="is-muted is-break">Identificador: ${draft.id}</p>`}` : html`<p class="is-muted">Prazo, confiança, exemplos e dados para concluir a tarefa.</p>`}
        </${Section}>
      </div>
    </fieldset>
  </form>`;
}
