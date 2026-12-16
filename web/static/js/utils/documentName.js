// Prefer persisted sender metadata; older messages only carry it in the marker.
export function documentName(message) {
  const marker = (message.content || '').match(/^(?:\[[^\]]+\]:\s*)?\[Documento (?:recebido|enviado): ([^\]]+)\]/);
  const name = message.media_name || (marker && marker[1]);
  if (name && name.toLowerCase() !== 'documento') return name;
  return (message.media_path || '').split('/').pop() || 'Documento';
}
