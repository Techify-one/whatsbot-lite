// Instructions field with "@" mentions of attached files, like the chat composer
// or VS Code: typing "@" opens a searchable list under the caret, arrows/Enter/Tab
// pick a file and mentions of attached files are highlighted behind the text.
import { h } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import htm from 'htm';
import { applyMention, attachmentKindLabel, filterAttachments, mentionQuery, scanMentions } from '../utils/intentsLogic.js';
const html = htm.bind(h);

const COPIED_STYLES = ['boxSizing', 'width', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
  'borderStyle', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'fontFamily', 'fontSize', 'fontWeight',
  'fontStyle', 'letterSpacing', 'lineHeight', 'textTransform', 'textIndent', 'tabSize', 'wordSpacing'];

// Position of character `index` inside the textarea, relative to its top-left corner.
function caretPoint(textarea, index) {
  const style = getComputedStyle(textarea);
  const probe = document.createElement('div');
  for (const key of COPIED_STYLES) probe.style[key] = style[key];
  Object.assign(probe.style, {position: 'absolute', visibility: 'hidden', top: '0', left: '-9999px',
    whiteSpace: 'pre-wrap', overflowWrap: 'break-word', overflow: 'hidden', width: textarea.offsetWidth + 'px'});
  probe.textContent = textarea.value.slice(0, index);
  const marker = document.createElement('span');
  marker.textContent = '​';
  probe.appendChild(marker);
  document.body.appendChild(probe);
  const point = {top: marker.offsetTop - textarea.scrollTop, left: marker.offsetLeft - textarea.scrollLeft,
    height: parseFloat(style.lineHeight) || 20};
  probe.remove();
  return point;
}

function KindIcon({kind}) {
  const paths = {
    image: html`<rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="m21 17-5-5-9 8" />`,
    video: html`<rect x="3" y="5" width="13" height="14" rx="2" /><path d="m16 10 5-3v10l-5-3" />`,
    audio: html`<path d="M9 18V6l11-2v12" /><circle cx="6" cy="18" r="3" /><circle cx="17" cy="16" r="3" />`,
    document: html`<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M8 13h8M8 17h5" />`,
  };
  return html`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[kind] || paths.document}</svg>`;
}

let instance = 0;

export function MentionTextarea({label, value, onChange, items, rows = 4, onCaret, ...props}) {
  const text = String(value || '');
  const files = Array.isArray(items) ? items : [];
  const area = useRef(null), mirror = useRef(null), wrap = useRef(null);
  const [mention, setMention] = useState(null);   // {start, query}
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState(null);       // {top, left, above}
  const id = useRef('mention-' + (++instance)).current;
  const pendingCaret = useRef(null);
  const options = mention ? filterAttachments(files, mention.query) : [];
  // Writing normal text after "@" (no match and a space typed) closes the list.
  const open = !!mention && (options.length > 0 || !/\s/.test(mention.query));

  function syncMirror() {
    const textarea = area.current, back = mirror.current;
    if (!textarea || !back) return;
    const style = getComputedStyle(textarea);
    // Same box as the textarea minus its scrollbar, so both wrap lines at the same place.
    const scrollbar = textarea.offsetWidth - textarea.clientWidth
      - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth);
    back.style.width = (textarea.offsetWidth - Math.max(0, scrollbar)) + 'px';
    back.style.height = textarea.offsetHeight + 'px';
    back.scrollTop = textarea.scrollTop;
  }
  useLayoutEffect(() => {
    syncMirror();
    if (pendingCaret.current !== null && area.current) {
      const at = pendingCaret.current;
      pendingCaret.current = null;
      area.current.focus();
      area.current.setSelectionRange(at, at);
    }
  });
  useEffect(() => {
    const textarea = area.current;
    if (!textarea || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(syncMirror);
    observer.observe(textarea);
    return () => observer.disconnect();
  }, []);

  function track(textarea) {
    const caret = textarea.selectionEnd;
    onCaret?.(caret);
    const found = textarea.selectionStart === caret ? mentionQuery(textarea.value, caret) : null;
    setMention(current => {
      if (!found) return null;
      if (!current || current.start !== found.start) setActive(0);
      return found;
    });
    if (!found) { setPlace(null); return; }
    const point = caretPoint(textarea, found.start);
    const box = textarea.getBoundingClientRect();
    const below = window.innerHeight - (box.top + point.top + point.height);
    const width = Math.min(320, textarea.offsetWidth);
    setPlace({
      top: point.top + point.height + 4,
      bottom: textarea.offsetHeight - point.top + 4,
      left: Math.max(0, Math.min(point.left, textarea.offsetWidth - width)),
      width,
      above: below < 260 && box.top + point.top > below,
    });
  }
  function choose(item) {
    const textarea = area.current;
    if (!textarea || !mention || !item) return;
    const result = applyMention(textarea.value, mention.start, textarea.selectionEnd, item.name);
    pendingCaret.current = result.caret;
    onCaret?.(result.caret);
    setMention(null);
    onChange(result.text);
  }
  function keyDown(e) {
    if (!open) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); e.stopPropagation();
      if (options.length) setActive(i => (i + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
    } else if ((e.key === 'Enter' || e.key === 'Tab') && options.length) {
      e.preventDefault(); e.stopPropagation();
      choose(options[Math.min(active, options.length - 1)]);
    } else if (e.key === 'Escape') {
      // Close only the list; the editor stays open.
      e.preventDefault(); e.stopPropagation();
      setMention(null);
    }
  }

  // Highlight layer: same text, transparent, with marks behind attached-file mentions.
  const {found} = scanMentions(text, files);
  const pieces = [];
  let from = 0;
  for (const m of found) {
    if (m.start > from) pieces.push(text.slice(from, m.start));
    pieces.push(html`<mark class="mt-mark">${text.slice(m.start, m.end)}</mark>`);
    from = m.end;
  }
  pieces.push(text.slice(from) + '\n');

  const current = Math.min(active, Math.max(options.length - 1, 0));
  return html`<label class="ie-field mt-field">
    <span class="ie-field-label">${label}</span>
    <div class="mt-wrap" ref=${wrap}>
      <div class="mt-mirror ie-input" ref=${mirror} aria-hidden="true">${pieces}</div>
      <textarea ...${props} ref=${area} rows=${rows} class="wa-field ie-input mt-input" value=${text}
        role="combobox" aria-autocomplete="list" aria-expanded=${open} aria-controls=${id + '-list'}
        aria-activedescendant=${open && options.length ? id + '-' + current : undefined}
        onInput=${e => { onChange(e.target.value); track(e.target); }}
        onKeyDown=${keyDown}
        onKeyUp=${e => { if (!['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(e.key) || !open) track(e.target); }}
        onClick=${e => track(e.target)}
        onSelect=${e => onCaret?.(e.target.selectionEnd)}
        onScroll=${() => { syncMirror(); if (mention && area.current) track(area.current); }}
        onBlur=${e => { onCaret?.(e.target.selectionEnd); setMention(null); }} />
      ${open && place && html`<div class="mt-popup" id=${id + '-list'} role="listbox" aria-label="Arquivos anexados"
          style=${{left: place.left + 'px', width: place.width + 'px', ...(place.above ? {bottom: place.bottom + 'px'} : {top: place.top + 'px'})}}>
        ${options.length ? options.map((item, index) => html`<div key=${item.id || item.name} id=${id + '-' + index} role="option"
            aria-selected=${index === current} class=${'mt-option' + (index === current ? ' is-active' : '')}
            onMouseDown=${e => { e.preventDefault(); choose(item); }} onMouseEnter=${() => setActive(index)}>
            <span class="mt-option-icon"><${KindIcon} kind=${item.kind} /></span>
            <span class="mt-option-name">${item.name}</span>
            <span class="mt-option-kind">${attachmentKindLabel(item.kind)}</span>
          </div>`)
        : html`<div class="mt-empty">${files.length
            ? 'Nenhum arquivo anexado com “' + mention.query + '”.'
            : 'Nenhum arquivo anexado ainda. Use Anexar arquivos, abaixo, e cite-os aqui com @.'}</div>`}
        ${options.length > 0 && html`<div class="mt-hint">↑↓ navegar · Enter selecionar · Esc fechar</div>`}
      </div>`}
    </div>
  </label>`;
}
