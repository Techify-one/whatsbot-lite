// Popup "espaço quase no limite": aparece quando o espaço usado chega a 90% do limite definido em
// Arquivos (o limite que, ao ser atingido, para de guardar mídia nova). Só avisa: nada é bloqueado aqui.
//
// <StorageWarnHost enabled=${config.disk_limit_gb > 0} /> é montado UMA vez na raiz do app.js.
// Sem limite (`enabled` falso) NADA roda: nenhum request, nenhum timer.
// Com limite, consulta GET /api/files/usage ao abrir, a cada 30 min e quando o servidor avisa que
// arquivos mudaram (WS storage_changed, repassado pelo useWebSocket como 'whatsbot:storage-changed').
// Quem define o limite na própria tela Arquivos dispara 'whatsbot:storage-limit-saved' e o aviso
// passa a valer na hora, sem recarregar a página. A decisão vive em utils/storageWarn.js.

import { h } from 'preact';
import { useState, useEffect, useRef } from 'preact/hooks';
import htm from 'htm';
import nav from '../utils/navigation.js';
import { getFilesUsage } from '../services/api.js';
import {
  STORAGE_WARN_TEXT, POLL_MS, shouldShow, snooze, warnState, warnText,
} from '../utils/storageWarn.js';

const html = htm.bind(h);

// O WS avisa a cada arquivo que muda; junta rajadas numa consulta só.
const STORAGE_EVENT_DEBOUNCE_MS = 3000;

// `onClose(snooze)` e `onGoToFiles(snooze)` recebem o estado da caixa "Não mostrar nas próximas 24h".
export function StorageWarnModal({ state, onClose, onGoToFiles }) {
  const goRef = useRef(null);
  const [snoozeChecked, setSnoozeChecked] = useState(false);
  // O Escape é registrado uma vez só (efeito sem dependências): lê a caixa por ref para não usar um valor velho.
  const snoozeRef = useRef(false);
  snoozeRef.current = snoozeChecked;
  const text = warnText(state);

  useEffect(() => {
    if (goRef.current) goRef.current.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(snoozeRef.current); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, []);

  return html`
    <div class="fixed inset-0 bg-black/50 z-[130] flex items-center justify-center p-4"
         onClick=${(e) => { if (e.target === e.currentTarget) onClose(snoozeChecked); }}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="storage-warn-title"
           aria-describedby="storage-warn-msg"
           class="bg-wa-bg rounded-2xl shadow-2xl max-w-sm w-full p-6">
        <div class="flex items-start gap-3">
          <div class="shrink-0 w-10 h-10 rounded-full bg-amber-500/15 text-amber-500 flex items-center justify-center text-[20px]" aria-hidden="true">⚠</div>
          <div class="min-w-0">
            <h2 id="storage-warn-title" class="text-[16px] font-semibold text-wa-text break-words">${text.title}</h2>
            <div id="storage-warn-msg" class="mt-1 text-[14px] text-wa-secondary leading-snug">
              <p class="text-wa-text font-medium">${text.message}</p>
              <p class="mt-2">${text.body}</p>
              <p class="mt-2">${text.hint}</p>
            </div>
          </div>
        </div>
        <div class="mt-5 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <button type="button" onClick=${() => onClose(snoozeChecked)}
            class="px-4 py-2 rounded-lg text-[14px] border border-wa-border text-wa-text hover:bg-wa-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-wa-teal">
            ${STORAGE_WARN_TEXT.closeLabel}
          </button>
          <button type="button" ref=${goRef} onClick=${() => onGoToFiles(snoozeChecked)}
            class="px-4 py-2 rounded-lg text-[14px] font-medium bg-wa-teal text-white hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wa-teal">
            ${STORAGE_WARN_TEXT.confirmLabel}
          </button>
        </div>
        <label class="flex items-center gap-2 mt-4 text-[14px] text-wa-text cursor-pointer">
          <input type="checkbox" checked=${snoozeChecked}
            onChange=${(e) => setSnoozeChecked(e.target.checked)}
            class="w-4 h-4 rounded border-wa-border accent-wa-teal" />
          ${STORAGE_WARN_TEXT.snoozeLabel}
        </label>
      </div>
    </div>
  `;
}

const onFilesScreen = () => window.location.pathname.startsWith('/arquivos');

/** Montar uma vez na raiz do app (app.js). Fechado ou sem limite, não renderiza nada. */
export function StorageWarnHost({ enabled }) {
  const [usage, setUsage] = useState(null);
  // O limite foi definido na tela Arquivos nesta sessão: a config do app.js ainda não sabe disso.
  const [limitJustSet, setLimitJustSet] = useState(false);
  const [, force] = useState(0);
  // Fechado nesta carga da página (sem a caixa "Não mostrar nas próximas 24h"): volta ao abrir/atualizar.
  const [closedNow, setClosedNow] = useState(false);
  const active = enabled || limitJustSet;

  useEffect(() => {
    const onLimitSaved = (e) => setLimitJustSet(!!(e && e.detail && e.detail.gb > 0));
    window.addEventListener('whatsbot:storage-limit-saved', onLimitSaved);
    return () => window.removeEventListener('whatsbot:storage-limit-saved', onLimitSaved);
  }, []);

  useEffect(() => {
    if (!active) { setUsage(null); return undefined; }
    let alive = true;
    let timer = null;

    async function check(refresh) {
      try {
        const res = await getFilesUsage(refresh);
        if (alive && res && res.ok) setUsage(res.data);
      } catch { /* sem rede agora: a próxima consulta tenta de novo */ }
    }

    const onStorage = () => {
      clearTimeout(timer);
      timer = setTimeout(() => check(true), STORAGE_EVENT_DEBOUNCE_MS);
    };
    const onRoute = () => force((n) => n + 1);

    check(false);
    const poll = setInterval(() => check(false), POLL_MS);
    window.addEventListener('whatsbot:storage-changed', onStorage);
    window.addEventListener('whatsbot:storage-limit-saved', onStorage);
    window.addEventListener('popstate', onRoute);
    return () => {
      alive = false;
      clearInterval(poll);
      clearTimeout(timer);
      window.removeEventListener('whatsbot:storage-changed', onStorage);
      window.removeEventListener('whatsbot:storage-limit-saved', onStorage);
      window.removeEventListener('popstate', onRoute);
    };
  }, [active]);

  // Na própria tela Arquivos a barra de uso já mostra o quanto falta e a pessoa já está resolvendo.
  if (!active || !usage || closedNow || onFilesScreen() || !shouldShow(usage)) return null;
  const state = warnState(usage);

  function dismiss(snoozeChecked) {
    if (snoozeChecked) snooze();
    setClosedNow(true);
  }

  function goToFiles(snoozeChecked) {
    if (snoozeChecked) snooze();
    // Quem foi a Arquivos não precisa do aviso de volta ao sair de lá, na mesma carga da página.
    setClosedNow(true);
    // Mesmo desvio do menu da engrenagem: empurra a URL e deixa o app.js reagir.
    nav.push('/arquivos');
    window.dispatchEvent(new PopStateEvent('popstate'));
  }

  return html`<${StorageWarnModal} state=${state} onClose=${dismiss} onGoToFiles=${goToFiles} />`;
}

export default StorageWarnHost;
