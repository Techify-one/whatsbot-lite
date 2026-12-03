// Busca da tela "Gerenciar plugins" — lógica pura (sem Preact), testável em node.
//
// Por padrão a pesquisa olha SÓ o título do card (`name`, ou o `id` quando o plugin não
// declara nome). Com `includeDescription` ligado, passa a considerar também a descrição
// (curta e completa). Todas as palavras digitadas precisam aparecer (E), em qualquer ordem,
// ignorando maiúsculas e acentos.
//
// O destaque ("estilo Ctrl+F") usa os MESMOS termos e a MESMA normalização da filtragem,
// então tudo que faz o card passar no filtro é o que aparece marcado.

// Normaliza UM caractere: sem acento e em minúsculas. Pode virar '' (marca combinante solta)
// ou mais de um caractere (ex.: 'İ'), por isso o mapeamento de índices abaixo é por caractere.
function foldChar(ch) {
  return ch.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function fold(value) {
  return String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Palavras da consulta, já normalizadas. Vazio = sem pesquisa. */
export function searchTerms(query) {
  return fold(query).trim().split(/\s+/).filter(Boolean);
}

/** Título que o card mostra — e onde a pesquisa padrão procura. */
export function pluginTitle(plugin) {
  return String((plugin && (plugin.name || plugin.id)) ?? '');
}

/** Textos de descrição de um plugin (curta primeiro, depois a completa), sem vazios. */
export function pluginDescriptions(plugin) {
  const out = [];
  for (const value of [plugin && plugin.short_description, plugin && plugin.description]) {
    if (value != null && String(value) !== '' && !out.includes(String(value))) out.push(String(value));
  }
  return out;
}

export function filterPlugins(plugins, query, { includeDescription = false } = {}) {
  const terms = searchTerms(query);
  if (!terms.length) return plugins;
  return plugins.filter(plugin => {
    const fields = [pluginTitle(plugin)];
    if (includeDescription) fields.push(...pluginDescriptions(plugin));
    const text = fold(fields.join(' '));
    return terms.every(term => text.includes(term));
  });
}

/**
 * Trechos de `text` onde algum termo aparece, como `[{ start, end }]` em índices do TEXTO
 * ORIGINAL (já mesclados e ordenados). Ignora acento/caixa; `terms` vêm de `searchTerms`.
 */
export function matchRanges(text, terms) {
  const source = String(text ?? '');
  if (!source || !terms || !terms.length) return [];
  let folded = '';
  const startOf = [];   // índice do texto original onde começa cada char normalizado
  const endOf = [];     // índice do texto original logo após o char que o gerou
  let i = 0;
  for (const ch of source) {
    const f = foldChar(ch);
    const next = i + ch.length;
    for (let k = 0; k < f.length; k++) { startOf.push(i); endOf.push(next); }
    folded += f;
    i = next;
  }
  const raw = [];
  for (const term of terms) {
    if (!term) continue;
    let from = 0;
    for (;;) {
      const at = folded.indexOf(term, from);
      if (at < 0) break;
      raw.push({ start: startOf[at], end: endOf[at + term.length - 1] });
      from = at + term.length;
    }
  }
  raw.sort((a, b) => a.start - b.start || a.end - b.end);
  const merged = [];
  for (const r of raw) {
    const last = merged[merged.length - 1];
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
    else merged.push({ ...r });
  }
  return merged;
}

/** Quebra `text` em pedaços `{ text, hit }` para renderizar com <mark> nos acertos. */
export function highlightParts(text, terms) {
  const source = String(text ?? '');
  const ranges = matchRanges(source, terms);
  if (!ranges.length) return source ? [{ text: source, hit: false }] : [];
  const parts = [];
  let cursor = 0;
  for (const r of ranges) {
    if (r.start > cursor) parts.push({ text: source.slice(cursor, r.start), hit: false });
    parts.push({ text: source.slice(r.start, r.end), hit: true });
    cursor = r.end;
  }
  if (cursor < source.length) parts.push({ text: source.slice(cursor), hit: false });
  return parts;
}

/**
 * Recorte de `text` que começa um pouco antes do primeiro acerto — para o acerto aparecer
 * no card mesmo quando a descrição é longa. Sem acerto, ou texto curto, devolve o original.
 */
export function excerptAround(text, terms, { max = 180, lead = 40 } = {}) {
  const source = String(text ?? '');
  if (source.length <= max) return source;
  const [first] = matchRanges(source, terms);
  if (!first || first.end <= max - 10) return source;
  let start = Math.max(0, first.start - lead);
  // Começa numa palavra inteira (sem cortar no meio dela).
  const space = source.indexOf(' ', start);
  if (start > 0 && space >= 0 && space < first.start) start = space + 1;
  const cut = source.slice(start, start + max).trimEnd();
  return `…${cut}${start + max < source.length ? '…' : ''}`;
}

/**
 * Qual texto de descrição o card deve mostrar numa pesquisa que inclui a descrição:
 * o que o card já mostraria (curta, senão completa) se ele contém o acerto; do contrário
 * o primeiro que contém — assim o destaque nunca fica escondido num texto que não aparece.
 */
export function descriptionToShow(plugin, terms, includeDescription) {
  const shown = (plugin && (plugin.short_description || plugin.description)) || '';
  if (!includeDescription || !terms.length) return shown;
  const candidates = pluginDescriptions(plugin);
  const withHit = candidates.find(c => matchRanges(c, terms).length);
  if (!withHit) return shown;
  return matchRanges(shown, terms).length ? shown : withHit;
}
