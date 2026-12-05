import { h } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import htm from 'htm';
import { authHeaders, handleUnauthorized } from '../../services/api.js';
import { formatNumber, PAGE_SIZES } from './state.js';

export const html = htm.bind(h);
export async function api(path = '', method = 'GET', body, signal) {
  const response = await fetch('/api/intents' + path, { method, headers: authHeaders({ 'Content-Type': 'application/json' }), body: body === undefined ? undefined : JSON.stringify(body), signal });
  if (response.status === 401) handleUnauthorized();
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.ok) throw Error(result.error || 'Não foi possível concluir a solicitação.');
  return result.data;
}

export function useResource(path, version = 0) {
  const [value, setValue] = useState(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(!!path || path === '');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (path == null) return;
    const controller = new AbortController();
    setPending(true);
    setError('');
    api(path, 'GET', undefined, controller.signal).then(data => {
      if (!controller.signal.aborted) setValue(data);
    }).catch(e => {
      if (!controller.signal.aborted) setError(e.message);
    }).finally(() => {
      if (!controller.signal.aborted) setPending(false);
    });
    return () => controller.abort();
  }, [path, attempt, version]);
  return { value, setValue, error, pending, retry: () => retry(n => n + 1) };
}

export function plainClick(e) {
  return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.defaultPrevented;
}

export function Link({ href, go, children, ...props }) {
  return html`<a href=${href} ...${props} onClick=${e => { if (plainClick(e)) { e.preventDefault(); go(href); } }}>${children}</a>`;
}

export function Field({ label, value, onChange, multiline, error, ...props }) {
  const control = { value: Array.isArray(value) ? value.join('\n') : value ?? '', onInput: e => onChange(e.target.value), 'aria-invalid': error ? 'true' : undefined, ...props };
  return html`<label class="is-field"><span>${label}</span>${multiline ? html`<textarea rows="3" ...${control} />` : html`<input ...${control} />`}${error && html`<small class="is-error-text">${error}</small>`}</label>`;
}

export function Select({ label, value, onChange, options, error, ...props }) {
  return html`<label class="is-field"><span>${label}</span><select ...${props} aria-invalid=${error ? 'true' : undefined} value=${value} onChange=${e => onChange(e.target.value)}>${Object.entries(options).map(([key, text]) => html`<option key=${key} value=${key}>${text}</option>`)}</select>${error && html`<small class="is-error-text">${error}</small>`}</label>`;
}

export function Skeleton({ columns = 3 }) {
  return html`<div class="is-skeleton" role="status" aria-label="Carregando…">${Array.from({ length: 5 }, (_, row) => html`<div key=${row}>${Array.from({ length: columns }, (_, col) => html`<span key=${col}></span>`)}</div>`)}</div>`;
}

export function LoadError({ error, retry }) {
  return html`<div class="is-load-error" role="alert"><span>${error}</span><button type="button" onClick=${retry}>Tentar de novo</button></div>`;
}

export function Pagination({ count, start, page, pages, size, update }) {
  return html`<footer class="is-pagination">
    <span>${count ? `${formatNumber(start + 1)}–${formatNumber(Math.min(count, start + size))} de ${formatNumber(count)}` : '0 resultados'}</span>
    <div><label>Mostrar <select value=${size} onChange=${e => update({ tamanho: Number(e.target.value), pagina: 1 })}>${PAGE_SIZES.map(n => html`<option key=${n} value=${n}>${n}</option>`)}</select></label>
    <button type="button" disabled=${page <= 1} aria-label="Página anterior" onClick=${() => update({ pagina: page - 1 })}>‹</button>
    <span>Página ${formatNumber(page)} de ${formatNumber(pages)}</span>
    <button type="button" disabled=${page >= pages} aria-label="Próxima página" onClick=${() => update({ pagina: page + 1 })}>›</button></div>
  </footer>`;
}

export function Dialog({ title, children, close, busy = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const opener = document.activeElement;
    const dialog = ref.current;
    dialog.showModal();
    dialog.querySelector('[data-focus]')?.focus();
    return () => {
      dialog.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  return html`<dialog ref=${ref} aria-label=${title} onCancel=${e => { e.preventDefault(); if (!busy) close(); }}
      onClick=${e => { if (!busy && e.target === e.currentTarget) close(); }}>
    <div class="is-dialog-content"><h2>${title}</h2>${children}</div>
  </dialog>`;
}

export function Confirm({ title, text, verb, waiting, danger, busy, error, close, submit, cancelLabel = 'Cancelar' }) {
  return html`<${Dialog} title=${title} close=${close} busy=${busy}>
    <p>${text}</p>${error && html`<p role="alert" class="is-error-text">${error}</p>`}
    <footer><button type="button" data-focus disabled=${busy} onClick=${close}>${cancelLabel}</button>
    <button type="button" class=${danger ? 'is-danger' : 'is-primary'} disabled=${busy} onClick=${submit}>${busy ? waiting : verb}</button></footer>
  </${Dialog}>`;
}

export function SafeJson({ value }) {
  return html`<pre class="is-json">${JSON.stringify(value, null, 2)}</pre>`;
}
