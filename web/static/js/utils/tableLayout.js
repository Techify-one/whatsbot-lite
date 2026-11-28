// Núcleo puro das tabelas (sem DOM/Preact) — usado por table.js e testado em tests/table-core.test.mjs.
export const TL_PREFIX = "whatsbot.table.";
export const TL_MIN = 48;
export const TL_MAX = 1200;
export function cleanLayout(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const order = Array.isArray(value.order) ? [...new Set(value.order.filter(k => typeof k === 'string'))] : [];
  const vis = Object.fromEntries(Object.entries(value.vis || {}).filter(([k,v]) => k !== '__proto__' && typeof v === 'boolean'));
  const widths = Object.fromEntries(Object.entries(value.widths || {}).filter(([k,v]) => k !== '__proto__' && Number.isFinite(v) && v >= TL_MIN));
  return {order, vis, widths};
}

export const ACT = "__actions";

/* --------------------------- funções puras ------------------------------ */
export function loadTableLayout(id) {
  try { const v = JSON.parse(localStorage.getItem(TL_PREFIX + id)); return cleanLayout(v); } catch { return {}; }
}
export function saveTableLayout(id, l) {
  try {
    const empty = !(l.order && l.order.length) && !Object.keys(l.vis || {}).length && !Object.keys(l.widths || {}).length;
    if (empty) localStorage.removeItem(TL_PREFIX + id); else localStorage.setItem(TL_PREFIX + id, JSON.stringify(l));
  } catch { /* storage cheio/bloqueado: segue só em memória */ }
}
// Ordem efetiva (pinned primeiro), visibilidade e lista do menu.
export function resolveColumns(columns, layout = {}) {
  layout = cleanLayout(layout);
  const pinned = columns.filter((c) => c.pinned);
  const free = columns.filter((c) => !c.pinned);
  const keys = free.map((c) => c.key);
  const saved = (layout.order || []).filter((k) => keys.includes(k));
  const order = [...saved, ...keys.filter((k) => !saved.includes(k))];
  const byKey = Object.fromEntries(free.map((c) => [c.key, c]));
  const vis = layout.vis || {};
  const isVisible = (c) => c.pinned || c.hideable === false || (c.key in vis ? !!vis[c.key] : !c.hidden);
  const ordered = order.map((k) => byKey[k]);
  return { ordered, visible: [...pinned, ...ordered.filter(isVisible)], isVisible };
}
export function moveColumn(order, key, target, side) {
  if (key === target) return order;
  const out = order.filter((k) => k !== key);
  const i = out.indexOf(target);
  if (i < 0) return order;
  out.splice(side === "after" ? i + 1 : i, 0, key);
  return out;
}
export const sortFn = (c) => (typeof c.sort === "function" ? c.sort : c.sort ? (r) => r[c.key] : null);
export function sortRows(rows, columns, sort) {
  const col = sort && sort.key && columns.find((c) => c.key === sort.key && c.sort);
  if (!col) return rows;
  const val = sortFn(col);
  return [...rows].sort((a, b) => {
    const va = val(a), vb = val(b);
    const cmp = typeof va === "number" && typeof vb === "number" ? va - vb
      : String(va ?? "").localeCompare(String(vb ?? ""), "pt-BR", { numeric: true, sensitivity: "base" });
    return sort.dir === "desc" ? -cmp : cmp;
  });
}

export function sortFromSearch(search, prefix = '', fallback = {key:null,dir:'asc'}) {
  const params = new URLSearchParams(search);
  const name = prefix ? prefix + '_' : '';
  const key = params.get(name + 'sort');
  return key ? {key,dir:params.get(name + 'dir') === 'desc' ? 'desc' : 'asc'} : fallback;
}
export function searchWithSort(search, sort, prefix = '') {
  const params = new URLSearchParams(search);
  const name = prefix ? prefix + '_' : '';
  if (sort.key) {
    params.set(name + 'sort',sort.key);
    params.set(name + 'dir',sort.dir === 'desc' ? 'desc' : 'asc');
  } else {
    params.delete(name + 'sort'); params.delete(name + 'dir');
  }
  const query = params.toString();
  return query ? '?' + query : '';
}
