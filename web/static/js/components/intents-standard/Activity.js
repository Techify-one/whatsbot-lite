import { useRef, useState } from 'preact/hooks';
import { decisionModels } from '../../utils/intentsLogic.js';
import { api, Dialog, Field, html, Link, LoadError, SafeJson, Skeleton, useResource } from './parts.js';
import { allowedTaskActions, decisionStatus, DECISION_LABELS, formatDate, formatMoney, formatNumber, formatPercent, reasonLabel, TASK_ACTIONS, taskLabel, taskName } from './state.js';

function Facts({ entries }) {
  return html`<dl class="is-facts">${entries.filter(([, value]) => value != null && value !== '' && value !== '—').map(([label, value]) => html`<div key=${label}><dt>${label}</dt><dd>${value}</dd></div>`)}</dl>`;
}

export function ClassificationTest({ names }) {
  const settings = useResource('/settings');
  const techify = settings.value?.provider === 'techify_decisions';
  const catalog = useResource(techify ? '/models' : null);
  const [text, setText] = useState(''), [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false), [result, setResult] = useState(null), [error, setError] = useState('');
  const operation = useRef(false);
  const ready = settings.value && !settings.pending && !settings.error && (!techify || !catalog.pending && !catalog.error && decisionModels(catalog.value).some(m => m.id === settings.value.model && m.available));
  async function test(e) {
    e.preventDefault();
    if (!ready || !text.trim() || operation.current) return;
    operation.current = true; setBusy(true); setError(''); setResult(null);
    try { setResult(await api('/test', 'POST', { text, phone: phone.trim() })); }
    catch (err) { setError(err.message); }
    finally { operation.current = false; setBusy(false); }
  }
  return html`<div class="is-test-grid">
    <form class="is-section" onSubmit=${test}><header><h2>Mensagem de exemplo</h2></header><div class="is-section-body">
      <p class="is-muted">O teste pode consumir crédito. Não envia mensagens, não cria tarefas e não executa ferramentas.</p>
      <${Field} label="Conversa para testar elegibilidade (opcional)" value=${phone} onChange=${setPhone} class="is-name-width" placeholder="Número do contato ou identificador do grupo" disabled=${busy} />
      <${Field} label="O que a pessoa escreveria?" multiline rows="5" maxlength="12000" value=${text} onChange=${setText} disabled=${busy} />
      ${settings.error && html`<${LoadError} error=${settings.error} retry=${settings.retry} />`}
      ${catalog.error && techify && html`<${LoadError} error=${catalog.error} retry=${catalog.retry} />`}
      ${!ready && !settings.error && !catalog.error && (settings.pending || catalog.pending && techify ? html`<${Skeleton} columns=${1} />` : html`<p class="is-attention">${catalog.value?.reason || 'O modelo salvo não está disponível.'} <a href="/painel?aba=modelos-midia#intent-model">Configurar detecção de intenções</a></p>`)}
      <button class="is-primary" type="submit" disabled=${!ready || busy || !text.trim()}>${busy ? 'Testando…' : 'Testar sem executar'}</button>
      ${error && html`<p class="is-error-text" role="alert">${error}</p>`}
    </div></form>
    <section class="is-section" aria-live="polite"><header><h2>Resultado</h2></header><div class="is-section-body">
      ${busy ? html`<${Skeleton} columns=${2} />` : !result ? html`<p class="is-muted">Envie uma mensagem de exemplo para ver a classificação.</p>` : html`
        <strong>${result.intent_id ? names[result.intent_id] || result.intent_id : 'Nenhuma intenção identificada'}</strong>
        <${Facts} entries=${[['Confiança', formatPercent(result.confidence)], ['Motivo', reasonLabel(result.reason)], ['Atendeu aos critérios da simulação', result.would_execute ? 'Sim' : 'Não']]} />
        <p class="is-muted">Nenhuma ação foi executada.</p>`}
    </div></section>
  </div>`;
}

const working = { approve: 'Aprovando…', pause: 'Pausando…', transfer: 'Transferindo…', cancel: 'Cancelando…' };
const explanations = {
  approve: 'Autoriza o início ou a retomada da tarefa. Operações de escrita exigem aprovação específica.',
  pause: 'Pausa a tarefa nesta conversa. Ela não executará novas ações até ser retomada.',
  transfer: 'Encerra a tarefa para que uma pessoa assuma a conversa.',
  cancel: 'Encerra a tarefa nesta conversa. O que já foi enviado ou executado não é desfeito.',
};
const events = { classification: 'Classificação', classification_failed: 'Falha de classificação', state_transition: 'Mudança de situação', owner_control: 'Ação do operador', authorization_revoked: 'Autorização removida' };

export function TaskDialog({ task, close, onUpdate }) {
  const [action, setAction] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(false);
  const operation = useRef(false);
  const uncertain = !!task.payload?.outcome_unknown;
  const pending = task.payload?.pending_operation;
  const actions = allowedTaskActions(task);
  async function submit() {
    if (operation.current || !actions.includes(action) || uncertain && !checked) return;
    operation.current = true; setBusy(true); setError('');
    try {
      const next = await api(`/tasks/${encodeURIComponent(task.id)}/${action}`, 'POST', { reconciled: uncertain && checked });
      setAction(''); setChecked(false); onUpdate(next);
    } catch (err) { setError(err.message); }
    finally { operation.current = false; setBusy(false); }
  }
  function reset() { setAction(''); setChecked(false); setError(''); }
  return html`<${Dialog} title=${taskName(task)} close=${action ? reset : close} busy=${busy}>
    <${Facts} entries=${[['Conversa', task.phone], ['Situação', taskLabel(task)], ['Início', formatDate(task.created_at)], ['Atualização', formatDate(task.updated_at)], ['Vencimento', formatDate(task.expires_at)], ['Motivo', task.reason || task.error]]} />
    ${uncertain && html`<p class="is-attention" role="alert">O resultado na integração é incerto. Confira o que aconteceu antes de cancelar ou transferir. Liberar a conversa sem conferir pode duplicar ações.</p>`}
    ${pending && html`<section class="is-detail-block"><h3>Operação aguardando aprovação</h3><${Facts} entries=${[['Ferramenta', pending.tool], ['Conversa', task.phone]]} /><${SafeJson} value=${pending.args} /><p>Confira os parâmetros e os efeitos antes de aprovar.</p></section>`}
    ${error && html`<p class="is-error-text" role="alert">${error}</p>`}
    ${action ? html`<section class="is-detail-block"><h3>${TASK_ACTIONS[action]} para ${task.phone}?</h3>
      <p>${action === 'approve' && pending ? `Autoriza ${pending.tool} com os parâmetros acima.` : explanations[action]}</p>
      ${uncertain && html`<label class="is-check"><input type="checkbox" checked=${checked} onChange=${e => setChecked(e.target.checked)} disabled=${busy} /> Conferi a operação na integração.</label>`}
      <footer><button type="button" onClick=${reset} disabled=${busy}>Voltar</button><button type="button" class=${action === 'cancel' ? 'is-danger' : 'is-primary'} disabled=${busy || uncertain && !checked} onClick=${submit}>${busy ? working[action] : TASK_ACTIONS[action]}</button></footer>
    </section>` : html`${task.audit?.length > 0 && html`<details class="is-detail-block"><summary>Decisões e diagnóstico</summary><ul class="is-audit">${task.audit.map(entry => html`<li key=${entry.id}><strong>${events[entry.event] || entry.event}</strong> <time>${formatDate(entry.created_at)}</time><${SafeJson} value=${entry.details} /></li>`)}</ul></details>`}
      <footer><button type="button" data-focus onClick=${close}>Fechar</button>${actions.map(name => html`<button key=${name} type="button" class=${name === 'cancel' ? 'is-danger' : name === 'approve' ? 'is-primary' : ''} onClick=${() => setAction(name)}>${TASK_ACTIONS[name]}</button>`)}</footer>`}
  </${Dialog}>`;
}

export function DecisionDialog({ entry, names, close, settingsLink }) {
  const d = entry.details || {};
  return html`<${Dialog} title=${names[d.intent_id] || d.intent_id || DECISION_LABELS[decisionStatus(entry)]} close=${close}>
    <${Facts} entries=${[['Situação', DECISION_LABELS[decisionStatus(entry)]], ['Data e hora', formatDate(entry.created_at)], ['Conversa', d.phone], ['Confiança', formatPercent(d.confidence)], ['Motivo', reasonLabel(d.reason)], ['Tempo de classificação', Number.isFinite(d.duration_ms) ? formatNumber(d.duration_ms) + ' ms' : null], ['Custo estimado', formatMoney(d.cost_estimate)]]} />
    ${d.circuit_open && html`<p class="is-attention">A classificação foi pausada temporariamente após falhas seguidas.</p>`}
    <footer>${entry.event === 'classification_failed' && html`<${Link} ...${settingsLink} class="is-button">Configurar detecção</${Link}>`}<button type="button" data-focus onClick=${close}>Fechar</button></footer>
  </${Dialog}>`;
}
