// Popup "Download bloqueado": o limite de espaço definido em Arquivos foi atingido.
// Aberto por `showStorageFull()` (utils/storageFull.js); o <StorageFullHost/> é montado
// UMA vez na raiz do app. Foco inicial no botão de ir para Arquivos, que é o que resolve.

import { h } from 'preact';
import { useState, useEffect, useRef } from 'preact/hooks';
import htm from 'htm';
import nav from '../utils/navigation.js';
import {
  STORAGE_FULL_TEXT, subscribeStorageFull, isStorageFullOpen, hideStorageFull,
} from '../utils/storageFull.js';

const html = htm.bind(h);

export function StorageFullModal({ onClose, onGoToFiles }) {
  const goRef = useRef(null);

  useEffect(() => {
    if (goRef.current) goRef.current.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, []);

  return html`
    <div class="fixed inset-0 bg-black/50 z-[130] flex items-center justify-center p-4"
         onClick=${(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="storage-full-title"
           aria-describedby="storage-full-msg"
           class="bg-wa-bg rounded-2xl shadow-2xl max-w-sm w-full p-6">
        <div class="flex items-start gap-3">
          <div class="shrink-0 w-10 h-10 rounded-full bg-amber-500/15 text-amber-500 flex items-center justify-center text-[20px]" aria-hidden="true">⚠</div>
          <div class="min-w-0">
            <h2 id="storage-full-title" class="text-[16px] font-semibold text-wa-text break-words">${STORAGE_FULL_TEXT.title}</h2>
            <div id="storage-full-msg" class="mt-1 text-[14px] text-wa-secondary leading-snug">
              <p>${STORAGE_FULL_TEXT.message}</p>
              <p class="mt-2">${STORAGE_FULL_TEXT.hint}</p>
            </div>
          </div>
        </div>
        <div class="mt-5 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <button type="button" onClick=${onClose}
            class="px-4 py-2 rounded-lg text-[14px] border border-wa-border text-wa-text hover:bg-wa-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-wa-teal">
            ${STORAGE_FULL_TEXT.closeLabel}
          </button>
          <button type="button" ref=${goRef} onClick=${onGoToFiles}
            class="px-4 py-2 rounded-lg text-[14px] font-medium bg-wa-teal text-white hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wa-teal">
            ${STORAGE_FULL_TEXT.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  `;
}

/** Montar uma vez na raiz do app (app.js). Fechado, não renderiza nada. */
export function StorageFullHost() {
  const [, force] = useState(0);
  useEffect(() => subscribeStorageFull(() => force((n) => n + 1)), []);
  if (!isStorageFullOpen()) return null;

  function goToFiles() {
    hideStorageFull();
    // Mesmo desvio do menu da engrenagem: empurra a URL e deixa o app.js reagir.
    nav.push('/arquivos');
    window.dispatchEvent(new PopStateEvent('popstate'));
  }

  return html`<${StorageFullModal} onClose=${hideStorageFull} onGoToFiles=${goToFiles} />`;
}

export default StorageFullHost;
