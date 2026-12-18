// "Arquivos para enviar" block of the intention editor: upload photos, videos,
// audio and documents, give each one a name and cite it in the instructions.
import { h } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import htm from 'htm';
import { authHeaders, handleUnauthorized } from '../services/api.js';
import { attachmentKindLabel, foldName, formatBytes, MAX_ATTACHMENTS, MAX_ATTACHMENT_BYTES, uniqueAttachmentName } from '../utils/intentsLogic.js';
const html = htm.bind(h);

function KindIcon({kind}) {
  const paths = {
    image: html`<rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="m21 17-5-5-9 8" />`,
    video: html`<rect x="3" y="5" width="13" height="14" rx="2" /><path d="m16 10 5-3v10l-5-3" />`,
    audio: html`<path d="M9 18V6l11-2v12" /><circle cx="6" cy="18" r="3" /><circle cx="17" cy="16" r="3" />`,
    document: html`<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M8 13h8M8 17h5" />`,
  };
  return html`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[kind] || paths.document}</svg>`;
}

// Thumbnails come from an authenticated route, so they are fetched as blobs.
function Thumb({item}) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (item.kind !== 'image') return undefined;
    let revoked = false, objectUrl = '';
    fetch('/api/intents/files/' + encodeURIComponent(item.id), {headers: authHeaders()})
      .then(r => (r.ok ? r.blob() : null))
      .then(blob => { if (blob && !revoked) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); } })
      .catch(() => {});
    return () => { revoked = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [item.id, item.kind]);
  return url
    ? html`<img class="ia-thumb" src=${url} alt="" />`
    : html`<span class="ia-thumb ia-thumb-icon"><${KindIcon} kind=${item.kind} /></span>`;
}

async function openFile(item) {
  const response = await fetch('/api/intents/files/' + encodeURIComponent(item.id), {headers: authHeaders()});
  if (response.status === 401) { handleUnauthorized(); return; }
  if (!response.ok) throw Error('Arquivo não encontrado.');
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url; link.target = '_blank'; link.rel = 'noopener'; link.download = item.file_name || item.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function IntentAttachments({items, onChange, onCite, disabled, onUploadState}) {
  const list = Array.isArray(items) ? items : [];
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState('');
  const input = useRef(null);
  const latest = useRef(list);
  latest.current = list;
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  async function upload(files) {
    setError('');
    const room = MAX_ATTACHMENTS - latest.current.length;
    const picked = [...files];
    if (picked.length > room) setError(`Uma intenção pode ter até ${MAX_ATTACHMENTS} arquivos. Os excedentes não foram enviados.`);
    onUploadState?.(true);
    try {
      for (const file of picked.slice(0, Math.max(0, room))) {
        if (file.size > MAX_ATTACHMENT_BYTES) { setError(`“${file.name}” passa do limite de ${formatBytes(MAX_ATTACHMENT_BYTES)}.`); continue; }
        if (!file.size) { setError(`“${file.name}” está vazio.`); continue; }
        setUploading(n => n + 1);
        try {
          const form = new FormData();
          form.append('file', file);
          const response = await fetch('/api/intents/files', {method: 'POST', headers: authHeaders(), body: form});
          if (response.status === 401) handleUnauthorized();
          const result = await response.json().catch(() => ({}));
          if (!response.ok || !result.ok) throw Error(result.error || 'Não foi possível enviar o arquivo.');
          const current = latest.current;
          const stored = {...result.data, name: uniqueAttachmentName(result.data.name, current)};
          latest.current = [...current, stored];
          onChange(latest.current);
        } catch (e) {
          if (mounted.current) setError(e.message);
        } finally {
          if (mounted.current) setUploading(n => n - 1);
        }
      }
    } finally {
      if (mounted.current) onUploadState?.(false);
    }
  }
  function rename(index, value) {
    onChange(list.map((item, i) => (i === index ? {...item, name: value} : item)));
  }
  function remove(index) {
    onChange(list.filter((_, i) => i !== index));
  }
  const duplicated = name => foldName(name) && list.filter(other => foldName(other.name) === foldName(name)).length > 1;

  return html`<div class="ia-block" aria-label="Arquivos para enviar">
    <div class="ia-head">
      <span class="ie-field-label">Arquivos para enviar (opcional)</span>
      <span class="ie-caption">${list.length}/${MAX_ATTACHMENTS}</span>
    </div>
    <p class="ie-caption">Fotos, vídeos, áudios, PDFs e outros documentos. Dê um nome a cada arquivo e, nas instruções, digite @ para citá-lo dizendo quando enviar, por exemplo: “Se pedirem o cardápio, envie @Cardápio”. Só os arquivos citados para a situação são enviados.</p>
    ${error && html`<p class="ie-error" role="alert">${error}</p>`}
    ${list.length > 0 && html`<ul class="ia-list">${list.map((item, index) => html`<li class="ia-item" key=${item.id}>
      <${Thumb} item=${item} />
      <div class="ia-info">
        <label class="ia-name"><span class="sr-only">Nome do arquivo ${index + 1}</span>
          <input class="wa-field ie-input" value=${item.name} maxlength="60" disabled=${disabled} aria-invalid=${!String(item.name || '').trim() || duplicated(item.name)}
            onInput=${e => rename(index, e.target.value)} placeholder="Nome usado nas instruções" /></label>
        <span class="ia-meta"><${KindIcon} kind=${item.kind} />${attachmentKindLabel(item.kind)} · ${item.file_name} · ${formatBytes(item.size)}</span>
        ${!String(item.name || '').trim() && html`<span class="ia-warn">Dê um nome a este arquivo.</span>`}
        ${duplicated(item.name) && html`<span class="ia-warn">Outro arquivo já usa este nome.</span>`}
      </div>
      <div class="ia-actions">
        <button type="button" class="ie-button" disabled=${disabled || !String(item.name || '').trim()} title=${'Inserir @' + (item.name || '').trim() + ' nas instruções'} onClick=${() => onCite(item.name.trim())}>Citar com @</button>
        <button type="button" class="ia-icon-button" aria-label=${'Abrir ' + item.name} title="Abrir" onClick=${() => openFile(item).catch(e => setError(e.message))}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg></button>
        <button type="button" class="ia-icon-button is-danger" disabled=${disabled} aria-label=${'Remover ' + item.name} title="Remover" onClick=${() => remove(index)}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 6h18M9 6V4h6v2M5 6l1 14h12l1-14" /></svg></button>
      </div>
    </li>`)}</ul>`}
    <input ref=${input} type="file" multiple class="hidden" onChange=${e => { const files = [...e.target.files]; e.target.value = ''; if (files.length) upload(files); }} />
    <button type="button" class="ie-button ia-add" disabled=${disabled || uploading > 0 || list.length >= MAX_ATTACHMENTS} onClick=${() => input.current?.click()}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m21 12-8.5 8.5a5 5 0 0 1-7-7L14 5a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 8" /></svg>
      ${uploading > 0 ? 'Enviando…' : 'Anexar arquivos'}
    </button>
  </div>`;
}
