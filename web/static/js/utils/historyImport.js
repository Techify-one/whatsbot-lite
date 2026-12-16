// Pure helpers of the WhatsApp history import form (components/HistoryImport.js),
// free of DOM, network and Preact so tests/historyImport.test.cjs runs on plain node.

const pad = (n) => String(n).padStart(2, '0');

export const ACTIVE_STATUSES = ['running', 'cancelling'];

/** Today in the browser's local calendar, as YYYY-MM-DD (the max of the date input). */
export function todayLocal(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** '' when `day` is a valid, non-future YYYY-MM-DD; otherwise the message to show. */
export function validateStartDate(day, today = todayLocal()) {
  if (!day) return 'Escolha a data a partir da qual as conversas serão importadas.';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const d = m && new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (!d || d.getFullYear() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) {
    return 'Data inválida.';
  }
  if (day > today) return 'A data não pode estar no futuro.';
  return '';
}

/**
 * First local instant of `day` with an explicit offset, e.g. 2026-11-01T00:00:00-03:00.
 * Uses the offset of that day (not of today) and, where DST skips midnight,
 * the first instant that exists on that day.
 */
export function localMidnightIso(day) {
  const [y, mo, d] = day.split('-').map(Number);
  const t = new Date(y, mo - 1, d);
  const off = -t.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const abs = Math.abs(off);
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}T${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** Body of POST /api/whatsapp/history-import. Every media flag is a strict boolean. */
export function buildPayload({ day, audio, images, documents, account }) {
  return {
    start_at: localMidnightIso(day),
    include_audio: audio === true,
    include_images: images === true,
    include_documents: documents === true,
    expected_account: account,
  };
}

/** Summary of the three independent attachment checkboxes. */
export function selectionLabel({ audio, images, documents }) {
  const picked = [
    audio && 'áudios',
    images && 'imagens',
    documents && 'arquivos',
  ].filter(Boolean);
  if (!picked.length) return 'Só mensagens';
  const list = picked.length > 1 ? `${picked.slice(0, -1).join(', ')} e ${picked[picked.length - 1]}` : picked[0];
  return `Mensagens com ${list}`;
}

export function isActive(run) {
  return !!run && ACTIVE_STATUSES.includes(run.status);
}

const num = (c, k) => Number((c || {})[k]) || 0;

/**
 * What to tell the person about a run: one of waiting, running, cancelling,
 * empty (finished without any data in the period), completed, partial,
 * failed, cancelled, interrupted. null for no run at all.
 */
export function displayState(run) {
  if (!run) return null;
  if (run.status === 'running') return run.phase === 'waiting' ? 'waiting' : 'running';
  if (run.status === 'completed') {
    const c = run.counts;
    const got = num(c, 'inserted') + num(c, 'existing') + num(c, 'audio') + num(c, 'image') + num(c, 'document');
    return got ? 'completed' : 'empty';
  }
  return run.status;
}

export const STATE_LABELS = {
  waiting: 'Aguardando o WhatsApp sincronizar',
  running: 'Importação em andamento',
  cancelling: 'Cancelando a importação...',
  empty: 'Concluída sem mensagens no período',
  completed: 'Importação concluída',
  partial: 'Importação concluída em parte',
  failed: 'A importação falhou',
  cancelled: 'Importação cancelada',
  interrupted: 'Importação interrompida',
};

export const PHASE_LABELS = {
  waiting: 'Aguardando o WhatsApp sincronizar as conversas',
  reading: 'Lendo as conversas',
  older: 'Pedindo mensagens mais antigas ao celular',
  media: 'Baixando arquivos',
  done: 'Finalizando',
};

export function formatBytes(bytes) {
  const b = Number(bytes) || 0;
  if (b < 1024) return `${b} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = b / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i += 1; }
  return `${v.toFixed(v < 10 ? 1 : 0).replace('.', ',')} ${units[i]}`;
}

// [key, label, always shown]
const COUNT_ROWS = [
  ['chats', 'Conversas examinadas', true],
  ['inserted', 'Mensagens adicionadas', true],
  ['existing', 'Mensagens que já existiam', false],
  ['conflicts', 'Mensagens ignoradas por conflito', false],
  ['no_anchor', 'Conversas sem referência para buscar mais antigas', false],
  ['limited', 'Conversas com período incompleto', false],
  ['audio', 'Áudios baixados', false],
  ['audio_failed', 'Áudios indisponíveis', false],
  ['image', 'Imagens baixadas', false],
  ['image_failed', 'Imagens indisponíveis', false],
  ['document', 'Documentos baixados', false],
  ['document_failed', 'Documentos indisponíveis', false],
  ['oversize', 'Arquivos pulados por tamanho', false],
  ['errors', 'Falhas', false],
];

/** Real counters of a run as [{label, value}], never a percentage. */
export function countRows(counts) {
  const rows = COUNT_ROWS
    .filter(([k, , always]) => always || num(counts, k) > 0)
    .map(([k, label]) => ({ label, value: String(num(counts, k)) }));
  if (num(counts, 'bytes') > 0) rows.push({ label: 'Espaço usado pelos arquivos', value: formatBytes(num(counts, 'bytes')) });
  return rows;
}
