// Aviso "armazenamento cheio": o botão Baixar de uma mídia não baixada foi bloqueado porque
// o limite de espaço definido em Arquivos foi atingido.
//
//   if (isStorageFullResponse(res) && showStorageFull()) return;
//
// O <StorageFullHost/> (components/StorageFullModal.js), montado UMA vez na raiz do app,
// renderiza o popup. O botão fica dentro da lista de mensagens, por isso o popup não é
// renderizado ali: um ancestral com rolagem/transform poderia prendê-lo. Sem host montado
// (ex.: teste em node) `showStorageFull` não faz nada e devolve `false`, e quem chamou
// cai no texto de erro de sempre.

// Código que o servidor manda em `error_code` (server/media_policy.py: STORAGE_FULL_CODE).
export const STORAGE_FULL_CODE = 'storage_full';

// Textos do popup: ficam num lugar só, para o teste conferir.
export const STORAGE_FULL_TEXT = {
  title: 'Download bloqueado',
  message: 'O download da mídia foi bloqueado pelo limite de armazenamento definido em Arquivos.',
  hint: 'Para conseguir baixar e visualizar, vá em Arquivos e apague algumas mídias.',
  confirmLabel: 'Ir para Arquivos',
  closeLabel: 'Fechar',
};

/** A resposta do servidor diz que o limite de espaço bloqueou o download? */
export function isStorageFullResponse(res) {
  return !!res && res.ok === false && res.error_code === STORAGE_FULL_CODE;
}

let _open = false;
const _subs = new Set();

function _emit() { for (const fn of _subs) { try { fn(); } catch (_) { /* ignore */ } } }

export function subscribeStorageFull(fn) {
  _subs.add(fn);
  return () => { _subs.delete(fn); };
}

/** O popup está aberto? */
export function isStorageFullOpen() { return _open; }

/** Abre o popup. Devolve `false` quando não há UI montada para mostrá-lo. */
export function showStorageFull() {
  if (!_subs.size) return false;
  _open = true;
  _emit();
  return true;
}

export function hideStorageFull() {
  if (!_open) return;
  _open = false;
  _emit();
}
