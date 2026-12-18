import { h } from 'preact';
import { useState, useEffect, useCallback, useRef } from 'preact/hooks';
import htm from 'htm';
import { getFilesUsage, getHistoryImportStatus, startHistoryImport, cancelHistoryImport } from '../services/api.js';
import { formatPhone } from './QRCode.js';
import { maskPhone } from '../utils/privacy.js';
import {
  todayLocal, validateStartDate, buildPayload, selectionLabel, isActive,
  displayState, countRows, STATE_LABELS, PHASE_LABELS,
} from '../utils/historyImport.js';

const html = htm.bind(h);

const POLL_MS = 2000;
const LOAD_ERROR = 'Não foi possível consultar a importação de histórico. Verifique a conexão com o WhatsBot-Lite e tente de novo.';

const BLOCKED_TEXT = 'Este WhatsBot-Lite já recebeu histórico de outra conta do WhatsApp. Para não misturar conversas de números diferentes, a importação está bloqueada para esta conta.';

const STATE_TONE = {
  waiting: 'bg-wa-panel border-wa-border',
  running: 'bg-wa-panel border-wa-border',
  cancelling: 'bg-wa-panel border-wa-border',
  empty: 'bg-amber-50 border-amber-200',
  completed: 'bg-green-50 border-green-200',
  partial: 'bg-amber-50 border-amber-200',
  failed: 'bg-red-50 border-red-200',
  cancelled: 'bg-wa-panel border-wa-border',
  interrupted: 'bg-amber-50 border-amber-200',
};

const STATE_HINT = {
  empty: 'O WhatsApp não entregou mensagens desse período. Você pode tentar de novo mais tarde ou escolher outra data.',
  partial: 'Parte do período ou alguns arquivos não puderam ser trazidos. O que foi importado continua nas conversas.',
  cancelled: 'O que já tinha sido importado continua nas conversas.',
  interrupted: 'A importação parou porque o WhatsBot-Lite reiniciou ou a conexão do WhatsApp mudou. Pode iniciar de novo: o que já foi importado não é duplicado.',
};

const MEDIA_OPTIONS = [
  { key: 'audio', label: 'Áudios e mensagens de voz' },
  { key: 'images', label: 'Imagens' },
  {
    key: 'documents',
    label: 'Documentos e outros arquivos',
    hint: 'PDF, Word, planilhas, apresentações, ZIP e qualquer outro formato enviado como arquivo.',
  },
];

/**
 * Form + progress of the WhatsApp history import. Shared by the setup wizard and
 * Painel → Sistema. Rendering it never starts anything: only the button does.
 * `active=false` (hidden tab) stops the status polling.
 */
export function HistoryImport({ id = 'history-import', active = true, connected, account, phoneMode }) {
  const [info, setInfo] = useState(null); // {account, supported, legacy, run}
  const [loadError, setLoadError] = useState('');
  const [day, setDay] = useState('');
  const [media, setMedia] = useState({ audio: false, images: false, documents: false });
  const [sharedOk, setSharedOk] = useState(false);
  const requestId = useRef(0);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [diskWarning, setDiskWarning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const id = ++requestId.current;
      const res = await getHistoryImportStatus();
      if (id !== requestId.current) return;
      if (res && res.ok && res.data) {
        setInfo(res.data);
        setLoadError('');
      } else {
        setLoadError((res && res.error) || LOAD_ERROR);
      }
    } catch {
      setLoadError(LOAD_ERROR);
    }
  }, []);

  const run = info && info.run;
  const running = isActive(run);

  useEffect(() => { if (active) load(); }, [active, connected, account, load]);
  useEffect(() => { setSharedOk(false); setConfirmCancel(false); }, [info?.account, run?.run_id]);
  useEffect(() => {
    if (!active || running || !(media.audio || media.images || media.documents)) return;
    let alive = true;
    getFilesUsage().then(r => { if (alive) setDiskWarning(r?.data?.percent >= 100); }).catch(() => {});
    return () => { alive = false; };
  }, [active, running, media]);

  // Poll only while this screen is visible and the server has a run going.
  useEffect(() => {
    if (!active || !running) return undefined;
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [active, running, load]);

  async function start(event) {
    event.preventDefault();
    const invalid = validateStartDate(day, todayLocal());
    if (invalid) { setError(invalid); return; }
    if (info.blocked) return;
    if (info.legacy && !sharedOk) {
      setError('Confirme que entendeu que as conversas importadas vão para a mesma base de conversas.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await startHistoryImport(buildPayload({ day, ...media, account: info.account }));
      if (res && res.ok && res.data) {
        setInfo((prev) => ({
          ...prev,
          run: { run_id: res.data.run_id, status: 'running', phase: 'waiting', counts: {}, message: '' },
        }));
      } else {
        setError((res && res.error) || 'Não foi possível iniciar a importação.');
      }
    } catch {
      setError('Não foi possível iniciar a importação. Verifique a conexão com o WhatsBot-Lite e tente de novo.');
    } finally {
      setBusy(false);
      load();
    }
  }

  async function cancel() {
    if (!run) return;
    setConfirmCancel(false);
    setBusy(true);
    setError('');
    try {
      const res = await cancelHistoryImport(run.run_id);
      if (res && res.ok) {
        setInfo((prev) => (prev && prev.run && prev.run.run_id === run.run_id
          ? { ...prev, run: { ...prev.run, status: 'cancelling' } }
          : prev));
      } else {
        setError((res && res.error) || 'Não foi possível cancelar a importação.');
      }
    } catch {
      setError('Não foi possível cancelar a importação. Tente de novo.');
    } finally {
      setBusy(false);
      load();
    }
  }

  const btnPrimary = 'px-4 py-2 rounded-lg text-sm font-semibold bg-wa-teal hover:bg-wa-tealDark text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
  const btnGhost = 'px-4 py-2 rounded-lg text-sm font-medium border border-wa-border bg-wa-bg hover:bg-wa-hover text-wa-text transition-colors disabled:opacity-50 disabled:cursor-not-allowed';

  if (!info) {
    return html`
      <div class="flex flex-col gap-2 text-sm text-wa-secondary">
        ${loadError ? html`
          <p role="alert" class="text-red-600">${loadError}</p>
          <div><button type="button" onClick=${load} class=${btnGhost}>Tentar de novo</button></div>
        ` : html`<p>Carregando...</p>`}
      </div>
    `;
  }

  function renderRun() {
    if (!run) return null;
    const state = displayState(run);
    const rows = countRows(run.counts);
    return html`
      <div class="p-3 rounded-lg border ${STATE_TONE[state] || 'bg-wa-panel border-wa-border'}">
        <div role="status" aria-live="polite" aria-atomic="true">
          <p class="text-sm font-semibold text-wa-text">
            ${running ? '' : 'Última importação: '}${STATE_LABELS[state] || run.status}
          </p>
          ${run.status === 'running' && run.phase !== 'waiting' && PHASE_LABELS[run.phase] ? html`
            <p class="text-xs text-wa-secondary mt-0.5">${PHASE_LABELS[run.phase]}...</p>
          ` : null}
          ${run.message ? html`<p class="text-xs text-wa-text mt-1">${run.message}</p>` : null}
          ${!running && STATE_HINT[state] ? html`<p class="text-xs text-wa-secondary mt-1">${STATE_HINT[state]}</p>` : null}
          <dl class="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1 mt-2 text-xs">
            ${rows.map((row) => html`
              <div key=${row.label} class="flex justify-between gap-3">
                <dt class="text-wa-secondary">${row.label}</dt>
                <dd class="text-wa-text font-semibold tabular-nums">${row.value}</dd>
              </div>
            `)}
          </dl>
        </div>
        ${running ? html`
          <p class="text-xs text-wa-secondary mt-2">
            Pode fechar esta página: a importação continua no servidor e o andamento aparece aqui quando você voltar.
          </p>
          ${run.status === 'running' ? html`
            <div class="mt-3">
              ${confirmCancel ? html`
                <p class="mb-2 text-sm text-wa-text">Cancelar a importação? As mensagens e os arquivos já importados serão mantidos.</p>
                <div class="flex flex-wrap gap-2">
                  <button type="button" class=${btnGhost} onClick=${() => setConfirmCancel(false)}>Continuar importando</button>
                  <button type="button" class=${btnPrimary} onClick=${cancel} disabled=${busy}>Confirmar cancelamento</button>
                </div>` : html`<button type="button" onClick=${() => setConfirmCancel(true)} disabled=${busy} class=${btnGhost}>Cancelar importação</button>`}
            </div>
          ` : null}
        ` : null}
      </div>
    `;
  }

  function renderForm() {
    if (!info.account) {
      return html`
        <div class="p-3 rounded-lg border bg-wa-panel border-wa-border text-sm text-wa-text flex flex-col gap-2">
          <p class="font-semibold">Nenhum WhatsApp conectado agora.</p>
          <p class="text-xs text-wa-secondary">
            Para importar, conecte primeiro: toque em <span class="font-semibold text-wa-text">QR Code</span> na barra de
            conexão no topo do painel e leia o código no celular em <span class="font-semibold text-wa-text">Configurações → Aparelhos conectados → Conectar um aparelho</span>.
            Depois volte aqui.
          </p>
          <div><button type="button" onClick=${load} class=${btnGhost}>Verificar novamente</button></div>
        </div>
      `;
    }
    const dateId = `${id}-date`;
    const dateHelpId = `${id}-date-help`;
    return html`
      <form onSubmit=${start} class="flex flex-col gap-3" noValidate>
        <p class="text-sm text-wa-text">
          Conta conectada: <span class="font-semibold">${maskPhone(formatPhone(info.account), phoneMode) || 'Número oculto'}</span>
        </p>

        <div class="flex flex-col gap-1">
          <label for=${dateId} class="text-sm font-semibold text-wa-text">Importar a partir de</label>
          <input
            id=${dateId}
            type="date" style="color-scheme:light"
            required
            max=${todayLocal()}
            value=${day}
            aria-describedby=${dateHelpId}
            onInput=${(e) => { setDay(e.currentTarget.value); setError(''); }}
            class="wa-field w-full sm:max-w-sm px-3 py-2 rounded-lg border border-wa-border text-sm"
          />
          <span id=${dateHelpId} class="text-xs text-wa-secondary">
            Desde a meia-noite desse dia, incluindo conversas individuais, grupos e arquivadas. Se o WhatsApp não informar o arquivamento, a conversa pode aparecer na caixa de entrada.
          </span>
        </div>

        <fieldset class="flex flex-col gap-2">
          <legend class="text-sm font-semibold text-wa-text mb-1">Tentar baixar também</legend>
          ${MEDIA_OPTIONS.map((opt) => html`
            <label key=${opt.key} class="flex items-start gap-2 text-sm text-wa-text cursor-pointer">
              <input
                type="checkbox"
                checked=${media[opt.key]}
                onChange=${(e) => setMedia((prev) => ({ ...prev, [opt.key]: e.currentTarget.checked }))}
                class="mt-0.5 w-4 h-4 shrink-0 accent-wa-teal"
              />
              <span>
                ${opt.label}
                ${opt.hint ? html`<span class="block text-xs text-wa-secondary">${opt.hint}</span>` : null}
              </span>
            </label>
          `)}
          ${diskWarning && (media.audio || media.images || media.documents) ? html`
            <p role="alert" class="text-sm text-amber-700">O limite de armazenamento foi atingido. O histórico será importado sem baixar novos anexos. Libere espaço em Arquivos e tente de novo.</p>` : null}
          <p class="text-xs text-wa-secondary">
            Escolha: <span class="font-semibold text-wa-text">${selectionLabel(media)}</span>.
            Vídeos e figurinhas não são baixados. Nada é transcrito nem enviado para a IA.
          </p>
        </fieldset>

        <p class="text-xs text-wa-text">
          O WhatsApp pode não entregar todo o período ou arquivos antigos. Os downloads ocupam espaço em disco.
          A importação não envia respostas. A IA pode usar o histórico em conversas futuras.
        </p>
        <p class="text-xs text-wa-secondary">A busca traz mensagens anteriores às já salvas. Lacunas no meio da conversa podem permanecer. Repita para buscar anexos que faltam.</p>

        ${!info.supported ? html`
          <p class="p-3 rounded-lg border bg-amber-50 border-amber-200 text-xs text-amber-800">
            A versão instalada do motor do WhatsApp não consegue pedir mensagens mais antigas ao celular. Será importado
            só o que esta conexão já recebeu do WhatsApp.
          </p>
        ` : null}

        ${info.blocked ? html`
          <p role="alert" class="p-3 rounded-lg border bg-red-50 border-red-200 text-xs text-red-700">
            ${info.message || BLOCKED_TEXT}
          </p>
        ` : info.legacy ? html`
          <div class="p-3 rounded-lg border bg-amber-50 border-amber-200 text-xs text-amber-800 flex flex-col gap-2">
            <p>
              Este WhatsBot-Lite já tinha conversas gravadas antes de identificar a conta conectada. O histórico de
              ${maskPhone(formatPhone(info.account), phoneMode) || 'Número oculto'} será gravado na mesma base dessas conversas. Se outro número já esteve
              conectado aqui, as mensagens dos dois ficarão juntas nas mesmas conversas.
            </p>
            <label class="flex items-start gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked=${sharedOk}
                onChange=${(e) => { setSharedOk(e.currentTarget.checked); setError(''); }}
                class="mt-0.5 w-4 h-4 shrink-0 accent-wa-teal"
              />
              <span>Entendi e quero importar para essa mesma base</span>
            </label>
          </div>
        ` : null}

        <div>
          <button type="submit" disabled=${busy || !day || info.blocked || (info.legacy && !sharedOk)} class=${btnPrimary} style="scroll-margin-bottom:5rem">
            ${busy ? 'Iniciando...' : 'Iniciar importação'}
          </button>
        </div>
      </form>
    `;
  }

  return html`
    <div class="flex flex-col gap-4">
      ${renderRun()}
      ${error ? html`<p role="alert" class="text-sm text-red-600">${error}</p>` : null}
      ${loadError ? html`<p class="text-xs text-red-600">${loadError}</p>` : null}
      ${running ? null : renderForm()}
    </div>
  `;
}
