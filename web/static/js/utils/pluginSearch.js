// Search only public plugin metadata; keep card order and objects untouched.
function fold(value) {
  return String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export function filterPlugins(plugins, query) {
  const terms = fold(query).trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return plugins;
  return plugins.filter(plugin => {
    const text = fold([
      plugin.id, plugin.name, plugin.short_description, plugin.description,
      plugin.author, plugin.version,
      ...(Array.isArray(plugin.dependencies) ? plugin.dependencies : []),
    ].filter(value => value != null).join(' '));
    return terms.every(term => text.includes(term));
  });
}
