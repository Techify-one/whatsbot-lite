// Documents recovered from imported WhatsApp history live in
// statics/<media|operator>/private/, which /statics refuses. They are fetched
// through the authenticated Files endpoint (/api/files/{id}/preview), whose id
// the server decodes and re-validates from scratch.

const ROOT_BY_DIR = { media: 'received', operator: 'sent' };
const PRIVATE_RE = /^statics\/(media|operator)\/(private\/.+)$/;
export function isProtectedMedia(path) {
  return PRIVATE_RE.test(path || '');
}

// Same encoding as file_manager._encode_id: url-safe base64 of "root:rel", no padding.
export function protectedFileUrl(path, download = false) {
  const m = PRIVATE_RE.exec(path || '');
  if (!m) return '';
  let bin = '';
  new TextEncoder().encode(`${ROOT_BY_DIR[m[1]]}:${m[2]}`).forEach((b) => { bin += String.fromCharCode(b); });
  const id = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `/api/files/${encodeURIComponent(id)}/preview${download ? '?download=true' : ''}`;
}

// Always a download (never opened in the panel's origin), under the sender's name.
export async function downloadProtected(path, name, headers) {
  const res = await fetch(protectedFileUrl(path, true), { headers });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name || 'Documento';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
