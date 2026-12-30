import { h } from 'preact';
import { useState, useRef, useLayoutEffect } from 'preact/hooks';
import htm from 'htm';
import { formatBubbleTime } from './utils.js';
import { CARD_VARIANTS, collapsedPreview, toolCallName } from '../../services/messageView.js';

const html = htm.bind(h);

const LOCK_PATH = 'M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1s3.1 1.39 3.1 3.1v2z';
const TOOL_PATH = 'M22.7 19l-9.1-9.1c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6 6 9 1.6 4.7C.4 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.4.4 1 .4 1.4 0l2.3-2.3c.5-.4.5-1.1.1-1.4z';
const iconPath = (icon) => (icon === 'tool' ? TOOL_PATH : LOCK_PATH);

// Centered, panel-only cards for `transcription` and `tool_call` messages.
// Minimized to a one-line chip by default (like whatsbot-pro); tap to expand,
// tap the header to minimize again. The component is CONTROLLED: the container
// owns which cards are expanded (see cardStateKey), so state follows the message
// when older history is prepended.
export function SystemMessageCard({ message: m, fmt, collapsed = true, onToggleCollapse = null }) {
  const variant = CARD_VARIANTS[m.role];
  if (!variant) return null;

  const onKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (onToggleCollapse) onToggleCollapse();
    }
  };

  if (collapsed) {
    const preview = collapsedPreview(m.role, m.content);
    return html`
      <div data-mid=${m._id} class="wa-card flex justify-center mt-[4px]">
        <div
          role="button" tabIndex="0" aria-expanded="false"
          title=${m.content || ''}
          onClick=${onToggleCollapse}
          onKeyDown=${onKeyDown}
          class="wa-card-body max-w-[75%] rounded-[7.5px] px-[10px] py-[4px] text-[12px] leading-[16px] cursor-pointer flex items-center gap-1 min-w-0"
          style=${variant.style}>
          <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" class="shrink-0 opacity-80"><path d=${iconPath(variant.icon)}></path></svg>
          <span class="truncate min-w-0">
            <span class="font-semibold opacity-90">${variant.label}</span>${preview ? html`<span class="opacity-50" aria-hidden="true"> · </span><span class="opacity-80">${preview}</span>` : ''}
          </span>
          <span class="shrink-0 opacity-70 ml-[2px]" aria-hidden="true">▸</span>
        </div>
      </div>
    `;
  }

  return html`
    <div data-mid=${m._id} class="wa-card flex justify-center mt-[4px]">
      <div class="wa-card-body max-w-[75%] rounded-[7.5px] px-[10px] pt-[5px] pb-[6px] text-[12.5px] leading-[17px] whitespace-pre-wrap relative"
           style=${variant.style}>
        <span class="flex items-center gap-1 text-[10px] font-semibold mb-[2px] opacity-80 cursor-pointer"
              role="button" tabIndex="0" aria-expanded="true"
              onClick=${onToggleCollapse}
              onKeyDown=${onKeyDown}>
          <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><path d=${iconPath(variant.icon)}></path></svg>
          ${variant.label}
          <span class="ml-auto pl-2 opacity-70" aria-hidden="true">▾</span>
        </span>
        <span dangerouslySetInnerHTML=${{ __html: fmt(m.content) }}></span>
        <span class="float-right ml-[8px] mt-[2px] text-[10px] leading-[14px] whitespace-nowrap opacity-60">
          ${formatBubbleTime(m.ts)}
        </span>
      </div>
    </div>
  `;
}

// ── Chamadas de ferramenta seguidas: uma linha só ────────────────
//
// O grupo inteiro vira UM chip centralizado ("Chamada de tools · N"). O clique abre
// uma janela FLUTUANTE, no centro da conversa, com a lista na vertical; clicar numa ferramenta mostra o
// detalhe dela ali dentro (um por vez). Nada disso ocupa espaço na conversa, então as
// mensagens não descem. Uma chamada sozinha já abre no detalhe.
// `items`: [{ message, key }]. `openKey` (o detalhe aberto) é do container, que também
// o preenche no salto da busca: nesse caso a janelinha abre sozinha.
export function ToolCallGroup({ items, openKey = null, fmt, onToggle }) {
  const ref = useRef(null);
  const listRef = useRef(null);
  const [listOpen, setListOpen] = useState(false);
  const [place, setPlace] = useState(null);
  const shown = listOpen || openKey != null;
  const close = () => { setListOpen(false); if (openKey != null) onToggle(openKey); };
  const closeRef = useRef(close);
  closeRef.current = close;

  // No CENTRO da área de mensagens, usando quase toda a altura dela: cabe bem mais do
  // que presa ao chip, e o lugar não depende de onde o chip está na tela.
  useLayoutEffect(() => {
    if (!shown) return undefined;
    const update = () => {
      const thread = ref.current && ref.current.closest('.wa-thread');
      if (!thread) return;
      const area = thread.getBoundingClientRect();
      const margin = 12;
      setPlace(`left:${area.left + area.width / 2}px; top:${area.top + area.height / 2}px; transform:translate(-50%, -50%); `
        + `width:${Math.min(760, area.width - 2 * margin)}px; max-height:${area.height - 2 * margin}px;`);
    };
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) closeRef.current(); };
    // Na captura e com preventDefault: o Esc fecha só a janelinha, não a conversa.
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); closeRef.current(); } };
    update();
    // A área muda de tamanho sem a janela mudar: resposta com várias linhas, menu lateral.
    const thread = ref.current && ref.current.closest('.wa-thread');
    const watcher = new ResizeObserver(update);
    if (thread) watcher.observe(thread);
    window.addEventListener('resize', update);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      watcher.disconnect();
      window.removeEventListener('resize', update);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [shown]);

  // Detalhe que não coube: sobe a lista até a ferramenta aberta ficar no topo.
  useLayoutEffect(() => {
    const list = listRef.current;
    const item = list && list.querySelector('[data-open]');
    if (!item) return;
    const [box, row] = [list.getBoundingClientRect(), item.getBoundingClientRect()];
    if (row.bottom > box.bottom || row.top < box.top) list.scrollTop += row.top - box.top;
  }, [openKey, place]);

  const openList = () => {
    setListOpen(true);
    if (items.length === 1 && openKey == null) onToggle(items[0].key);
  };
  return html`
    <div class="flex justify-center mt-[4px]">
      <div ref=${ref} class="relative max-w-full">
        <button type="button" aria-haspopup="dialog" aria-expanded=${shown ? 'true' : 'false'}
          onClick=${shown ? close : openList}
          class="rounded-[7.5px] px-[10px] py-[4px] text-[12px] leading-[16px] cursor-pointer flex items-center gap-1"
          style=${CARD_VARIANTS.tool_call.style}>
          <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" class="shrink-0 opacity-80"><path d=${iconPath('tool')}></path></svg>
          <span class="font-semibold opacity-90">Chamada de tools</span>
          <span class="opacity-80">· ${items.length}</span>
          <span class="shrink-0 opacity-70 ml-[2px]" aria-hidden="true">${shown ? '▾' : '▸'}</span>
        </button>
        <!-- Âncoras do salto da busca: uma por mensagem, por cima do chip. -->
        ${items.map(({ message: m, key }) => html`<span key=${key} data-mid=${m._id} class="absolute inset-0 rounded-[7.5px] pointer-events-none"></span>`)}
        ${shown && place ? html`
          <div role="dialog" aria-label="Chamadas de tools"
            class="fixed z-[60] flex flex-col rounded-[10px] shadow-lg text-[12.5px] leading-[17px]"
            style=${`${CARD_VARIANTS.tool_call.style} color-scheme:dark; ${place}`}>
            <div class="flex items-center gap-2 px-[12px] pt-[7px] pb-[5px] text-[11px] font-semibold shrink-0">
              <span class="opacity-80">Chamada de tools · ${items.length}</span>
              <button type="button" aria-label="Fechar" title="Fechar" onClick=${close}
                class="ml-auto px-[6px] text-[16px] leading-[18px] cursor-pointer opacity-80 hover:opacity-100">×</button>
            </div>
            <div ref=${listRef} class="min-h-0 overflow-y-auto overscroll-contain px-[6px] pb-[6px]">
              ${items.map(({ message: m, key }) => {
                const open = key === openKey;
                return html`
                <div key=${key} data-open=${open ? '' : null} class="rounded-[6px] ${open ? 'bg-black/20' : ''}">
                  <button type="button" aria-expanded=${open ? 'true' : 'false'}
                    onClick=${() => { setListOpen(true); onToggle(key); }}
                    class="w-full text-left rounded-[6px] px-[6px] py-[5px] cursor-pointer flex items-start gap-2 hover:bg-black/20">
                    <span class="shrink-0 opacity-70" aria-hidden="true">${open ? '▾' : '▸'}</span>
                    <span class="min-w-0 flex-1 break-words">${toolCallName(m.content)}</span>
                    <span class="shrink-0 text-[10px] opacity-60">${formatBubbleTime(m.ts)}</span>
                  </button>
                  ${open ? html`
                    <div class="px-[22px] pb-[7px] text-[12px] leading-[17px]">
                      <div class="whitespace-pre-wrap break-words" dangerouslySetInnerHTML=${{ __html: fmt(m.content) }}></div>
                    </div>` : null}
                </div>`;
              })}
            </div>
          </div>` : null}
      </div>
    </div>
  `;
}
