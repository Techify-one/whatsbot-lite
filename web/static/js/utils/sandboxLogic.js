// Pure logic of the Sandbox screen (no DOM): GOWA-shaped webhook payloads for
// what the simulated customer does, and how the business's outbound traffic
// (`sandbox_event`, see gowa/sandbox.py) changes the customer's chat.
// Tested by tests/sandbox-logic.test.cjs.

export const SANDBOX_DEFAULT_PHONE = '5511999999999';

export function sandboxJid(phone) {
  return `${String(phone || '').replace(/\D/g, '')}@s.whatsapp.net`;
}

// Same style WhatsApp phones use for message ids (upper-case hex).
export function newWaMessageId() {
  let hex = '';
  const bytes = (globalThis.crypto && globalThis.crypto.getRandomValues)
    ? globalThis.crypto.getRandomValues(new Uint8Array(16))
    : Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  for (const b of bytes) hex += b.toString(16).padStart(2, '0');
  return ('3A' + hex).slice(0, 32).toUpperCase();
}

function nowTs() {
  return new Date().toISOString();
}

function base(phone, name, msgId) {
  const jid = sandboxJid(phone);
  return {
    id: msgId,
    chat_id: jid,
    from: jid,
    from_name: name || '',
    is_from_me: false,
    timestamp: nowTs(),
  };
}

// `message` event with a text body (optionally quoting a message).
export function buildTextPayload(phone, name, msgId, text, replyToMsgId = null) {
  const p = { ...base(phone, name, msgId), body: text };
  if (replyToMsgId) p.replied_id = replyToMsgId;
  return p;
}

// `message` event with media, as GOWA sends it after auto-download.
// `upload` is the answer of POST /api/sandbox/upload.
export function buildMediaPayload(phone, name, msgId, kind, upload, caption = '') {
  const p = base(phone, name, msgId);
  const info = { path: upload.path, mimetype: upload.mimetype || '' };
  if (kind === 'document') {
    info.file_name = upload.file_name || '';
    if (caption) info.caption = caption;
  } else if (kind === 'image' || kind === 'video') {
    if (caption) info.caption = caption;
  }
  p[kind] = info;
  if (caption) p.body = caption;
  return p;
}

export function buildPresencePayload(phone, state, media = 'text') {
  const jid = sandboxJid(phone);
  return { from: jid, chat_id: jid, state, media: media === 'audio' ? 'audio' : '' };
}

export function buildReadPayload(phone, msgIds) {
  const jid = sandboxJid(phone);
  return { chat_id: jid, from: jid, ids: [...msgIds], receipt_type: 'read', timestamp: nowTs() };
}

export function buildReactionPayload(phone, reactedMsgId, emoji) {
  const jid = sandboxJid(phone);
  return {
    id: newWaMessageId(), chat_id: jid, from: jid, is_from_me: false,
    reacted_message_id: reactedMsgId, reaction: emoji || '', timestamp: nowTs(),
  };
}

export function buildRevokePayload(phone, revokedMsgId) {
  const jid = sandboxJid(phone);
  return {
    id: newWaMessageId(), chat_id: jid, from: jid, is_from_me: false,
    revoked_message_id: revokedMsgId, revoked_from_me: true, revoked_chat: jid, timestamp: nowTs(),
  };
}

// GET /api/sandbox/history rows -> thread items of the customer's chat.
export function historyToThread(rows) {
  return (rows || []).map(m => {
    const fromBusiness = m.role === 'assistant';
    const reactions = m.reactions || {};
    let myReaction = null;
    let theirReaction = null;
    for (const [emoji, who] of Object.entries(reactions)) {
      if ((who || []).includes('me')) myReaction = emoji;
      if ((who || []).includes('business')) theirReaction = emoji;
    }
    return {
      msg_id: m.msg_id || null,
      fromBusiness,
      content: m.content || '',
      ts: m.ts,
      media_type: m.media_type || null,
      media_path: m.media_path || null,
      media_name: m.media_name || null,
      reply_to_msg_id: m.reply_to_msg_id || null,
      revoked: !!m.revoked,
      status: fromBusiness ? null : (m.status || 'read'),
      // Old business messages count as already read by the customer.
      readSent: true,
      myReaction,
      theirReaction,
    };
  });
}

// Apply one `sandbox_event` to the thread (returns a new array).
export function applySandboxEvent(thread, ev) {
  if (!ev || !ev.kind) return thread;
  if (ev.kind === 'message' || ev.kind === 'media') {
    if (ev.msg_id && thread.some(m => m.msg_id === ev.msg_id)) return thread;
    const item = {
      msg_id: ev.msg_id || null, fromBusiness: true, ts: ev.ts || Date.now() / 1000,
      reply_to_msg_id: ev.reply_to_msg_id || null, readSent: false,
      content: ev.kind === 'message' ? (ev.text || '') : (ev.caption || ''),
      media_type: ev.kind === 'media' ? ev.media_type : null,
      media_path: ev.kind === 'media' ? ev.media_path : null,
      media_name: ev.kind === 'media' ? (ev.file_name || null) : null,
    };
    if (item.media_type === 'document') {
      item.content = `[Documento recebido: ${item.media_name || 'documento'}]` + (ev.caption ? `\n${ev.caption}` : '');
    }
    return [...thread, item];
  }
  if (ev.kind === 'read') {
    const ids = new Set(ev.msg_ids || []);
    // A read receipt covers every earlier message of the customer too.
    let lastIdx = -1;
    thread.forEach((m, i) => { if (!m.fromBusiness && ids.has(m.msg_id)) lastIdx = i; });
    if (lastIdx === -1) return thread;
    return thread.map((m, i) => (!m.fromBusiness && i <= lastIdx && m.status !== 'failed' && m.status !== 'sending')
      ? { ...m, status: 'read' } : m);
  }
  if (ev.kind === 'reaction') {
    return thread.map(m => m.msg_id === ev.msg_id ? { ...m, theirReaction: ev.emoji || null } : m);
  }
  if (ev.kind === 'revoke') {
    return thread.map(m => m.msg_id === ev.msg_id ? { ...m, revoked: true } : m);
  }
  return thread;
}
