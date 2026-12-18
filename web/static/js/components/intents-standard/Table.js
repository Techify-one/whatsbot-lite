import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { loadTableLayout, saveTableLayout, resolveColumns, moveColumn } from '../../utils/tableLayout.js';
import { html, Link, plainClick } from './parts.js';
import { nextSort } from './state.js';

export function useColumns(id, columns) {
  const [layout, setLayout] = useState(() => loadTableLayout(id));
  const { ordered, visible, isVisible } = resolveColumns(columns, layout);
  function change(fn, persist = true) {
    setLayout(previous => {
      const next = fn(previous);
      if (persist) saveTableLayout(id, next);
      return next;
    });
  }
  const keys = ordered.map(c => c.key);
  return {
    ordered, visible, isVisible, layout,
    toggle: key => change(l => ({ ...l, vis: { ...l.vis, [key]: !isVisible(columns.find(c => c.key === key)) } })),
    shift(key, offset) {
      const shown = visible.filter(c => !c.pinned).map(c => c.key);
      const target = shown[shown.indexOf(key) + offset];
      if (target) change(l => ({ ...l, order: moveColumn(keys, key, target, offset < 0 ? 'before' : 'after') }));
    },
    reorder: (key, target, side) => change(l => ({ ...l, order: moveColumn(keys, key, target, side) })),
    width: (key, width, persist) => change(l => ({ ...l, widths: { ...l.widths, [key]: width } }), persist),
    auto: key => change(l => ({ ...l, widths: Object.fromEntries(Object.entries(l.widths || {}).filter(([k]) => k !== key)) })),
    reset: () => change(() => ({})),
  };
}

export function Popup({ children, label, active, className = '', panelLabel = label }) {
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  function close(focus = false) { setOpen(false); if (focus) ref.current?.querySelector('button')?.focus(); }
  useLayoutEffect(() => {
    if (!open) return;
    const trigger = ref.current.firstElementChild;
    const panel = ref.current.lastElementChild;
    const anchor = trigger.getBoundingClientRect();
    const viewport = document.documentElement;
    const below = viewport.clientHeight - anchor.bottom - 12;
    const above = anchor.top - 12;
    const placeAbove = panel.offsetHeight > below && above > below;
    const height = Math.max(72, placeAbove ? above : below);
    panel.style.maxHeight = height + 'px';
    panel.style.left = Math.max(8, Math.min(anchor.right - panel.offsetWidth, viewport.clientWidth - panel.offsetWidth - 8)) + 'px';
    panel.style.top = Math.max(8, placeAbove ? anchor.top - panel.offsetHeight - 4 : anchor.bottom + 4) + 'px';
    function outside(e) { if (!ref.current?.contains(e.target)) close(); }
    function escape(e) { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); close(true); } }
    function moved(e) { if (!(e.target instanceof Node) || !panel.contains(e.target)) close(); }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    window.addEventListener('scroll', moved, true);
    window.addEventListener('resize', moved);
    panel.querySelector('input:not(:disabled),select,button:not(:disabled),a')?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('scroll', moved, true);
      window.removeEventListener('resize', moved);
    };
  }, [open]);
  return html`<div class=${'is-popup ' + className} ref=${ref}><button type="button" aria-expanded=${open} aria-label=${panelLabel} aria-haspopup="dialog" class=${active || open ? 'is-active' : ''} onClick=${() => setOpen(!open)}>${label}</button>
    ${open && html`<div class="is-popover" role="dialog" aria-label=${panelLabel}>${children(close)}</div>`}</div>`;
}

export function ColumnsMenu({ columns }) {
  const { ordered, visible, isVisible, toggle, shift, reset } = columns;
  const shown = visible.filter(c => !c.pinned);
  return html`<${Popup} label="Colunas">${() => html`
    ${visible.filter(c => c.pinned).map(c => html`<label key=${c.key}><input type="checkbox" checked disabled />${c.label}</label>`)}
    ${ordered.map(c => html`<div class="is-column-option" key=${c.key}>
      <label><input type="checkbox" checked=${isVisible(c)} onChange=${() => toggle(c.key)} />${c.label}</label>
      <button type="button" disabled=${!isVisible(c) || shown[0] === c} aria-label=${'Mover ' + c.label + ' para a esquerda'} onClick=${() => shift(c.key, -1)}>←</button>
      <button type="button" disabled=${!isVisible(c) || shown.at(-1) === c} aria-label=${'Mover ' + c.label + ' para a direita'} onClick=${() => shift(c.key, 1)}>→</button>
    </div>`)}<button type="button" onClick=${reset}>Todas as colunas como no início</button>`}</${Popup}>`;
}

export function Table({ columns, rows, state, update, go, hrefFor, actions, caption }) {
  const drag = useRef(null), suppress = useRef(false), resizeCleanup = useRef(null), contextRef = useRef(null);
  const [context, setContext] = useState(null);
  const [over, setOver] = useState('');
  useEffect(() => () => resizeCleanup.current?.(), []);
  useEffect(() => {
    if (!context) return;
    const close = () => setContext(null);
    function outside(e) { if (!contextRef.current?.contains(e.target)) close(); }
    function esc(e) { if (e.key === 'Escape') { e.preventDefault(); close(); context.trigger.focus(); } }
    contextRef.current?.querySelector('button:not(:disabled)')?.focus();
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', esc);
    window.addEventListener('resize', close);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', esc); window.removeEventListener('resize', close); };
  }, [context]);
  function resize(e, col) {
    if (!plainClick(e)) return;
    e.preventDefault(); e.stopPropagation();
    const target = e.currentTarget;
    const width = target.closest('th').getBoundingClientRect().width, start = e.clientX, pointer = e.pointerId;
    target.setPointerCapture(pointer);
    suppress.current = true;
    let nextWidth = null;
    const move = ev => {
      if (ev.pointerId !== pointer || Math.abs(ev.clientX - start) < 2 && nextWidth == null) return;
      nextWidth = Math.min(1200, Math.max(col.min || 96, Math.round(width + ev.clientX - start)));
      columns.width(col.key, nextWidth, false);
    };
    const finish = ev => {
      if (ev.pointerId !== pointer) return;
      if (nextWidth != null) columns.width(col.key, nextWidth);
      cleanup(); setTimeout(() => { suppress.current = false; }, 0);
    };
    const cleanup = () => {
      target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', finish);
      target.removeEventListener('pointercancel', finish); target.removeEventListener('lostpointercapture', finish);
      resizeCleanup.current = null;
    };
    target.addEventListener('pointermove', move); target.addEventListener('pointerup', finish);
    target.addEventListener('pointercancel', finish); target.addEventListener('lostpointercapture', finish);
    resizeCleanup.current = cleanup;
  }
  function contextMenu(e, col) {
    e.preventDefault();
    const trigger = e.currentTarget.querySelector('button');
    const bounds = trigger.getBoundingClientRect();
    setContext({ col, trigger, x: Math.max(8, Math.min(e.clientX || bounds.left, innerWidth - 250)), y: Math.max(8, Math.min(e.clientY || bounds.bottom, innerHeight - 200)) });
  }
  const visible = columns.visible;
  const widths = visible.map(c => columns.layout.widths?.[c.key] || c.width);
  const first = visible.find(c => c.pinned);
  const contextIndex = context ? visible.indexOf(context.col) : -1;
  function act(fn) { fn(); if (context.trigger.isConnected) context.trigger.focus(); setContext(null); }
  return html`<table class="is-table" style=${{ minWidth: widths.reduce((a, b) => a + b, actions ? 64 : 0) + 'px' }}>
    <caption class="sr-only">${caption}</caption>
    <colgroup>${visible.map((c, i) => html`<col key=${c.key} style=${c === first ? {} : { width: widths[i] + 'px' }} />`)}${actions && html`<col style="width:64px" />`}</colgroup>
    <thead><tr>${visible.map(c => html`<th key=${c.key} scope="col" class=${[c.pinned && 'is-pinned', over === c.key && 'is-drop', c.numeric && 'is-numeric'].filter(Boolean).join(' ')}
        aria-sort=${state.sort === c.key ? (state.dir === 'asc' ? 'ascending' : 'descending') : undefined}
        draggable=${!c.pinned} onContextMenu=${e => contextMenu(e, c)}
        onKeyDown=${e => { if (e.key === 'ContextMenu' || e.key === 'F10' && e.shiftKey) contextMenu(e, c); }}
        onDragStart=${e => { if (c.pinned || suppress.current) { e.preventDefault(); return; } drag.current = c.key; e.dataTransfer.setData('text/plain', c.key); e.dataTransfer.effectAllowed = 'move'; }}
        onDragOver=${e => { if (!c.pinned && drag.current && drag.current !== c.key) { e.preventDefault(); setOver(c.key); } }}
        onDrop=${e => { e.preventDefault(); if (!c.pinned && drag.current) { const box = e.currentTarget.getBoundingClientRect(); columns.reorder(drag.current, c.key, e.clientX < box.left + box.width / 2 ? 'before' : 'after'); } drag.current = null; setOver(''); }}
        onDragEnd=${() => { drag.current = null; setOver(''); }}>
      <button type="button" class="is-sort" onClick=${() => { if (!suppress.current) update(nextSort(state, c.key)); }}>${c.label}<span aria-hidden="true">${state.sort === c.key ? (state.dir === 'asc' ? '▲' : '▼') : '↕'}</span></button>
      <span class="is-resize" aria-hidden="true" title="Arraste para ajustar; dê dois cliques para largura automática" onPointerDown=${e => resize(e, c)} onDblClick=${e => { e.stopPropagation(); columns.auto(c.key); }}></span>
    </th>`)}${actions && html`<th scope="col" class="is-actions-head"><span class="sr-only">Ações</span></th>`}</tr></thead>
    <tbody>${rows.map(row => {
      const href = hrefFor(row);
      function open(e) {
        if (e.target.closest('a,button,input,select,textarea,.is-popup') || window.getSelection()?.toString()) return;
        if (plainClick(e)) go(href);
        else if (e.type === 'auxclick' && e.button === 1 || e.button === 0 && (e.ctrlKey || e.metaKey)) { e.preventDefault(); window.open(href, '_blank', 'noopener'); }
      }
      return html`<tr key=${row.id} onClick=${open} onAuxClick=${open} onMouseDown=${e => { if (e.button === 1 && !e.target.closest('a,button')) e.preventDefault(); }}>
        ${visible.map(c => html`<td key=${c.key} class=${[c.pinned && 'is-pinned', c.numeric && 'is-numeric'].filter(Boolean).join(' ')}>${c.pinned ? html`<${Link} href=${href} go=${go} class="is-cell-link">${c.render(row)}</${Link}>` : c.render(row)}</td>`)}
        ${actions && html`<td class="is-actions-cell">${actions(row)}</td>`}
      </tr>`;
    })}</tbody>
  </table>${context && html`<div class="is-context is-popover" role="dialog" aria-label=${'Coluna ' + context.col.label} ref=${contextRef} style=${{ left: context.x + 'px', top: context.y + 'px' }}>
    <button type="button" disabled=${context.col.pinned} onClick=${() => act(() => columns.toggle(context.col.key))}>Ocultar coluna</button>
    <button type="button" disabled=${context.col.pinned || contextIndex <= 1} onClick=${() => act(() => columns.shift(context.col.key, -1))}>Mover para a esquerda</button>
    <button type="button" disabled=${context.col.pinned || contextIndex >= visible.length - 1} onClick=${() => act(() => columns.shift(context.col.key, 1))}>Mover para a direita</button>
    <button type="button" onClick=${() => act(() => columns.auto(context.col.key))}>Largura automática</button>
    <button type="button" onClick=${() => act(columns.reset)}>Todas as colunas como no início</button>
  </div>`}`;
}
