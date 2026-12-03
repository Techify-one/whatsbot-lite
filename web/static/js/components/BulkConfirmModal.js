// Popup de confirmação de ação em lote sobre conversas ("Arquivar conversas → 1.250 conversas").
//
// Fluxo: `confirmBulk(count, {action})` (utils/bulkConfirm.js) enfileira um pedido e o
// <BulkConfirmHost/> — montado UMA vez na raiz do app — renderiza o modal e resolve a
// promessa com a escolha do operador. Foco inicial no CANCELAR: um Enter sem querer não
// dispara uma operação em massa.

import { h } from 'preact';
import { useState, useEffect, useRef } from 'preact/hooks';
import htm from 'htm';
import { bulkConfirmText } from '../utils/bulkConfirmPolicy.js';
import { subscribePending, getPending } from '../utils/bulkConfirm.js';

const html = htm.bind(h);

export function BulkConfirmModal({ action, count, onConfirm, onCancel }) {
  const cancelRef = useRef(null);
  const text = bulkConfirmText({ action, count });

  useEffect(() => {
    if (cancelRef.current) cancelRef.current.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, []);

  return html`
    <div class="fixed inset-0 bg-black/50 z-[130] flex items-center justify-center p-4"
         onClick=${(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="bulk-confirm-title"
           aria-describedby="bulk-confirm-msg"
           class="bg-wa-bg rounded-2xl shadow-2xl max-w-sm w-full p-6">
        <div class="flex items-start gap-3">
          <div class="shrink-0 w-10 h-10 rounded-full bg-amber-500/15 text-amber-500 flex items-center justify-center text-[20px]" aria-hidden="true">⚠</div>
          <div class="min-w-0">
            <h2 id="bulk-confirm-title" class="text-[16px] font-semibold text-wa-text break-words">${text.title}</h2>
            <p id="bulk-confirm-msg" class="mt-1 text-[14px] text-wa-secondary leading-snug">
              Esta ação será aplicada a <strong class="text-wa-text tabular-nums">${text.label}</strong>. Deseja continuar?
            </p>
          </div>
        </div>
        <div class="mt-5 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <button type="button" ref=${cancelRef} onClick=${onCancel}
            class="px-4 py-2 rounded-lg text-[14px] border border-wa-border text-wa-text hover:bg-wa-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-wa-teal">
            Cancelar
          </button>
          <button type="button" onClick=${onConfirm}
            class="px-4 py-2 rounded-lg text-[14px] font-medium bg-wa-teal text-white hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wa-teal">
            ${text.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  `;
}

/** Montar uma vez na raiz do app (app.js). Sem pedido pendente, não renderiza nada. */
export function BulkConfirmHost() {
  const [, force] = useState(0);
  useEffect(() => subscribePending(() => force(n => n + 1)), []);
  const pending = getPending();
  if (!pending) return null;
  return html`<${BulkConfirmModal} key=${pending.id} action=${pending.action} count=${pending.count}
    onConfirm=${() => pending.resolve(true)} onCancel=${() => pending.resolve(false)} />`;
}

export default BulkConfirmHost;
