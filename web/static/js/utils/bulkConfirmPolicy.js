// Política do aviso de confirmação para ações em LOTE sobre conversas — lógica pura
// (sem Preact), testável em node. A parte visual está em `bulkConfirm.js`.
//
// Regra: a ação só pede confirmação quando vai atingir MAIS de 50 conversas. Até 50
// (inclusive) ela roda direto, sem popup — o operador escolheu poucas e sabe o que fez.
// Acima disso o popup diz qual ação e em quantas conversas ela será aplicada.

export const BULK_CONFIRM_THRESHOLD = 50;

/** `true` quando a ação em lote precisa de confirmação (estritamente acima do limite). */
export function needsBulkConfirm(count, threshold = BULK_CONFIRM_THRESHOLD) {
  const n = Number(count);
  return Number.isFinite(n) && n > threshold;
}

/** "1 conversa" / "1.250 conversas" (separador de milhar pt-BR). */
export function conversationsLabel(count) {
  const n = Math.max(0, Math.trunc(Number(count) || 0));
  return `${n.toLocaleString('pt-BR')} ${n === 1 ? 'conversa' : 'conversas'}`;
}

/** Textos do popup para `action` (ex.: "Arquivar conversas") aplicada a `count` conversas. */
export function bulkConfirmText({ action = '', count = 0 } = {}) {
  const label = conversationsLabel(count);
  const what = String(action || '').trim();
  return {
    title: what || 'Confirmar ação em lote',
    label,
    message: `Esta ação será aplicada a ${label}. Deseja continuar?`,
    confirmLabel: `Confirmar (${label})`,
  };
}
