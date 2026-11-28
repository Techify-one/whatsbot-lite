// Shared-message view models also understand the text saved by older releases.
export function sharedContactsOf(message, content = message.content) {
  const text = String(content || '');
  if (!['contact', 'contacts'].includes(message.media_type)
      && !/^\[Contato compartilhado:/.test(text)) return [];
  const cards = [];
  const pattern = /\[Contato compartilhado: ([^\]\n]+)\]/g;
  for (const match of text.matchAll(pattern)) {
    const label = match[1].trim();
    const parts = label.match(/^(.*)\s+\(([+\d][\d\s().-]*)\)$/);
    const name = parts ? parts[1].trim() : label;
    const phone = parts ? parts[2] : (/^\+?[\d\s().-]+$/.test(label) ? label : '');
    const digits = phone.replace(/\D/g, '');
    cards.push({ name, phone, digits: /^\d{7,15}$/.test(digits) ? digits : '' });
  }
  // Old multi-contact rows saved names only. Do not guess numbers or split names
  // on commas: a display name may itself contain one.
  if (!cards.length && message.media_type === 'contacts') {
    const legacy = text.match(/^\[Contatos compartilhados \((\d+)\): ([\s\S]*)\]$/);
    if (legacy) cards.push({ name: legacy[2], phone: '', digits: '', count: Number(legacy[1]) });
  }
  return cards;
}

export function sharedContactCaption(content) {
  return String(content || '').replace(/\[Contato compartilhado: [^\]\n]+\]\s*/g, '').trim();
}

export function sharedLocationOf(message, content = message.content) {
  if (!['location', 'live_location'].includes(message.media_type)) return null;
  const raw = String(message.media_path || '').match(/^geo:([^,]+),([^,]+)$/);
  if (!raw || raw.slice(1).some(value => !value.trim())) return null;
  const numeric = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
  if (raw.slice(1).some(value => !numeric.test(value.trim()))) return null;
  const [lat, lng] = raw.slice(1).map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const live = message.media_type === 'live_location';
  const title = live ? 'Localização ao vivo' : 'Localização compartilhada';
  const description = String(content || '')
    .replace(/^\[Localização(?: ao vivo)?:?\s*([^\]]*)\]/i, '$1').trim();
  const bbox = [Math.max(-180, lng - 0.006), Math.max(-90, lat - 0.004),
    Math.min(180, lng + 0.006), Math.min(90, lat + 0.004)].join(',');
  return {
    lat, lng, live, title, description,
    mapsUrl: `https://www.google.com/maps?q=${encodeURIComponent(`${lat},${lng}`)}`,
    embedUrl: `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bbox)}&layer=mapnik&marker=${encodeURIComponent(`${lat},${lng}`)}`,
  };
}
