/**
 * soundDedupe — evita que N abas abertas do mesmo navegador toquem o MESMO alerta
 * N vezes. Cada aba recebe o próprio evento do WebSocket e chamava `playEvent`; o
 * throttle de 300ms do motor é por aba, então 3 abas = 3 sirenes simultâneas.
 *
 * Uma única aba "ganha" a vez por evento: usa a Web Locks API (atômica entre abas
 * da mesma origem) com `ifAvailable` e SEGURA o lock por `windowMs`. Quem não
 * consegue o lock fica mudo. Sem Web Locks, cai num claim em localStorage.
 * Abas em segundo plano esperam `hiddenDelayMs` antes de tentar, para que uma aba
 * visível (com o áudio destravado por gesto) ganhe a vez.
 *
 * Fail-open: qualquer erro/ausência de API → toca (melhor 2 sons que nenhum).
 */

export const DEDUPE_WINDOW_MS = 1500;
export const HIDDEN_DELAY_MS = 250;

const TAB_ID = Math.random().toString(36).slice(2);

function _hold(ms) { return new Promise((r) => setTimeout(r, ms)); }

/**
 * @param {string} key  identifica o evento (ex.: `ia_to_human`)
 * @param {() => void} play  toca o som (só chamado na aba vencedora)
 * @param {object} [env]  injeção p/ teste: { locks, storage, now, hidden, windowMs, hiddenDelayMs }
 */
export function playOncePerBrowser(key, play, env = {}) {
  const locks = 'locks' in env ? env.locks
    : (typeof navigator !== 'undefined' ? navigator.locks : null);
  const windowMs = env.windowMs ?? DEDUPE_WINDOW_MS;
  const hidden = env.hidden ?? (typeof document !== 'undefined' && document.hidden);
  const delay = hidden ? (env.hiddenDelayMs ?? HIDDEN_DELAY_MS) : 0;

  const attempt = () => {
    try {
      if (locks && typeof locks.request === 'function') {
        locks.request(`wb-sound:${key}`, { ifAvailable: true }, (lock) => {
          if (!lock) return undefined;      // outra aba já tocou/está tocando
          try { play(); } catch (_) { /* ignore */ }
          return _hold(windowMs);           // segura o lock durante a janela
        }).catch(() => { try { play(); } catch (_) { /* ignore */ } });
        return;
      }
      _storageClaim(key, play, env, windowMs);
    } catch (_) { try { play(); } catch (_e) { /* ignore */ } }
  };
  if (delay > 0) setTimeout(attempt, delay); else attempt();
}

function _storageClaim(key, play, env, windowMs) {
  const storage = env.storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  const now = (env.now ?? Date.now)();
  if (!storage) { play(); return; }
  const k = `wb_sound_claim:${key}`;
  let cur = null;
  try { cur = JSON.parse(storage.getItem(k) || 'null'); } catch (_) { cur = null; }
  if (cur && cur.tab !== TAB_ID && (now - cur.ts) < windowMs) return;
  try { storage.setItem(k, JSON.stringify({ tab: TAB_ID, ts: now })); } catch (_) { /* ignore */ }
  play();
}
