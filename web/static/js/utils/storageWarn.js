// Aviso "espaço quase no limite": o espaço usado chegou a 90% do limite definido em Arquivos
// (o mesmo limite que, ao ser atingido, para de guardar mídia nova e bloqueia o Baixar).
//
// O servidor decide e entrega pronto em GET /api/files/usage (server/media_policy.py: limit_warning):
//
//   limit_warning  true de 90% do limite até ele ser atingido (no limite o app já age: ver storageFull.js)
//   limit_bytes    0 = sem limite (nada disto aparece)
//   total_bytes    o mesmo "Espaço usado" da tela Arquivos
//
// Tudo aqui é puro (sem DOM): o popup (components/StorageWarnModal.js) só desenha o que estas
// funções decidem, e tests/storage-warn.test.cjs confere a regra.

const HOUR = 60 * 60 * 1000;
// Quanto tempo a caixa "Não mostrar nas próximas 24h" silencia o aviso. Sem a caixa marcada, "Agora não"
// só fecha o popup nesta carga da página (volta ao abrir/atualizar), igual ao aviso de saldo baixo.
export const SNOOZE_MS = 24 * HOUR;
// De quanto em quanto tempo uma tela aberta confere o uso de novo (além de abrir a página e do WS storage_changed).
export const POLL_MS = 30 * 60 * 1000;
export const SNOOZE_KEY = 'whatsbot_storage_warn_snoozed_until';

/** "1,5 GB", "820 MB"... (mesmo formato da tela Arquivos). */
export function formatBytes(n) {
  if (!n) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i += 1; }
  const digits = v >= 100 || i === 0 ? 0 : v >= 10 ? 1 : 2;
  return `${v.toFixed(digits).replace('.', ',')} ${units[i]}`;
}

/**
 * Estado do aviso a partir da resposta de /api/files/usage, ou null quando não há o que avisar
 * (sem limite, abaixo de 90%, já no limite, resposta incompleta ou com lixo).
 * O percentual é arredondado PARA BAIXO: 99,6% nunca aparece como "100%" enquanto ainda sobra espaço.
 */
export function warnState(usage) {
  if (!usage || typeof usage !== 'object' || usage.limit_warning !== true) return null;
  const limit = Number(usage.limit_bytes);
  const used = Number(usage.total_bytes);
  if (!Number.isFinite(limit) || limit <= 0 || !Number.isFinite(used) || used < 0) return null;
  return {
    used,
    limit,
    percent: Math.floor((used * 100) / limit),
    usedLabel: formatBytes(used),
    limitLabel: formatBytes(limit),
  };
}

/**
 * Textos (um lugar só), para quem não é técnico. `message` diz quanto já foi usado, `body` o que
 * acontece no limite (o mesmo comportamento descrito em Arquivos) e `hint` o que fazer.
 */
export function warnText(state) {
  if (!state) return null;
  return {
    title: 'Seu espaço de arquivos está quase no limite',
    message: `Você já usou ${state.usedLabel} dos ${state.limitLabel} do limite de espaço (${state.percent}%).`,
    body: 'Quando o limite for atingido, o WhatsBot deixa de guardar as fotos, vídeos, áudios e documentos novos que chegarem. As mensagens continuam aparecendo normalmente.',
    hint: 'Para evitar isso, vá em Arquivos e apague o que você não precisa mais.',
  };
}

export const STORAGE_WARN_TEXT = {
  confirmLabel: 'Ir para Arquivos',
  closeLabel: 'Agora não',
  snoozeLabel: 'Não mostrar nas próximas 24h',
};

// ---------------------------------------------------------------- "Não mostrar nas próximas 24h"

function defaultStorage() {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

/** Epoch (ms) até quando o aviso está silenciado; qualquer coisa estranha vira 0 (não silenciado). */
function readSnoozedUntil(storage) {
  try {
    const v = Number(storage && storage.getItem(SNOOZE_KEY));
    return Number.isFinite(v) && v > 0 ? v : 0;
  } catch { return 0; }
}

/** O aviso está silenciado agora? */
export function isSnoozed(now = Date.now(), storage = defaultStorage()) {
  return now < readSnoozedUntil(storage);
}

/** Caixa "Não mostrar nas próximas 24h" marcada: silencia o aviso por 24 h. Sem storage, não faz nada. */
export function snooze(now = Date.now(), storage = defaultStorage()) {
  if (!storage) return;
  try { storage.setItem(SNOOZE_KEY, String(now + SNOOZE_MS)); } catch { /* storage cheio ou bloqueado: o aviso só volta a aparecer */ }
}

/** O popup deve aparecer agora para esta resposta de uso? */
export function shouldShow(usage, now = Date.now(), storage = defaultStorage()) {
  return !!warnState(usage) && !isSnoozed(now, storage);
}
