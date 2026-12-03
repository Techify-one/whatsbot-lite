// Confirmação de ação em LOTE sobre conversas — ponto único para o core e para plugins
// (entregue aos plugins em `register({ confirmBulk })`, ver plugins/slots.js).
//
//   if (!(await confirmBulk(phones.length, { action: 'Arquivar conversas' }))) return;
//
// Até 50 conversas resolve `true` na hora, sem popup; acima disso abre o modal e resolve com
// a escolha do operador. Exige o <BulkConfirmHost/> montado na raiz (app.js). Sem UI montada
// (ex.: teste em node) o pedido NÃO fica pendurado para sempre: resolve `false`.

import { BULK_CONFIRM_THRESHOLD, needsBulkConfirm } from './bulkConfirmPolicy.js';

export { BULK_CONFIRM_THRESHOLD, needsBulkConfirm };

let _seq = 0;
const _queue = [];          // pedidos aguardando resposta (o primeiro é o exibido)
const _subs = new Set();

function _emit() { for (const fn of _subs) { try { fn(); } catch (_) { /* ignore */ } } }

export function subscribePending(fn) {
  _subs.add(fn);
  return () => { _subs.delete(fn); };
}

/** Pedido atualmente exibido (ou `null`). */
export function getPending() { return _queue[0] || null; }

/**
 * @param {number} count
 * @param {{action?: string, threshold?: number}} [opts]
 * @returns {Promise<boolean>}
 */
export function confirmBulk(count, { action = '', threshold = BULK_CONFIRM_THRESHOLD } = {}) {
  if (!needsBulkConfirm(count, threshold)) return Promise.resolve(true);
  if (!_subs.size) return Promise.resolve(false);   // ninguém para perguntar ⇒ não executa
  return new Promise((done) => {
    const req = {
      id: ++_seq, action, count,
      resolve: (answer) => {
        const i = _queue.indexOf(req);
        if (i >= 0) _queue.splice(i, 1);
        _emit();
        done(answer === true);
      },
    };
    _queue.push(req);
    _emit();
  });
}

export default confirmBulk;
