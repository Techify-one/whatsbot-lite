import { h } from 'preact';
import { useState, useEffect, useRef, useCallback } from 'preact/hooks';
import htm from 'htm';
import {
  getLogs, clearLogs, toggleContactAI, sandboxSetAutoReply,
  sandboxSession, sandboxRelease, sandboxHistory, sandboxClear, sandboxWebhook, sandboxUpload,
} from '../services/api.js';
import { AudioPlayer } from './contacts/AudioPlayer.js';
import { SendIcon, AttachIcon, MicIcon, StopIcon, DefaultAvatar, SingleCheckIcon, DoubleCheckIcon, ClockIcon, FailedIcon } from './contacts/icons.js';
import { formatBubbleTime, isSameDay, formatDateSeparator } from './contacts/utils.js';
import { formatWhatsApp } from '../utils/formatWhatsApp.js';
import { documentName } from '../utils/documentName.js';
import { mediaCaptionOf } from '../services/messageView.js';
import {
  SANDBOX_DEFAULT_PHONE, newWaMessageId, buildTextPayload, buildMediaPayload,
  buildPresencePayload, buildReadPayload, buildReactionPayload, buildRevokePayload,
  applySandboxEvent, historyToThread,
} from '../utils/sandboxLogic.js';

const html = htm.bind(h);

const LEVEL_COLORS = {
  DEBUG: 'text-wa-secondary',
  INFO: 'text-blue-600',
  WARNING: 'text-yellow-600',
  ERROR: 'text-red-500',
  CRITICAL: 'text-red-600 font-bold',
};
const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const STORAGE_KEY = 'whatsbot_sandbox_phone';
const NAME_KEY = 'whatsbot_sandbox_name';

function LogPanel() {
  const [logs, setLogs] = useState([]);
  const [autoScroll, setAutoScroll] = useState(true);
  const [filter, setFilter] = useState('');
  const logRef = useRef(null);

  const fetchLogs = useCallback(async () => {
    const res = await getLogs(300);
    if (res.ok) setLogs(res.data);
  }, []);

  useEffect(() => {
    fetchLogs();
    const t = setInterval(fetchLogs, 2000);
    return () => clearInterval(t);
  }, [fetchLogs]);

  useEffect(() => {
    if (autoScroll && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [logs, autoScroll]);

  const filtered = filter
    ? logs.filter(l => l.message.toLowerCase().includes(filter.toLowerCase()) || l.level.includes(filter.toUpperCase()))
    : logs;

  return html`
    <div class="flex flex-col h-full">
      <div class="flex items-center gap-2 mb-2">
        <h3 class="text-sm font-semibold text-wa-text uppercase tracking-wide">Logs</h3>
        <input type="text" placeholder="Filtrar logs..." value=${filter}
          onInput=${(e) => setFilter(e.target.value)}
          class="wa-field flex-1 border border-wa-border rounded px-2 py-1 text-xs focus:border-wa-teal focus:outline-none" />
        <label class="flex items-center gap-1 text-xs text-wa-secondary cursor-pointer select-none">
          <input type="checkbox" checked=${autoScroll} onChange=${(e) => setAutoScroll(e.target.checked)} class="accent-wa-teal" />
          Auto-scroll
        </label>
        <button onClick=${async () => { await clearLogs(); setLogs([]); }}
          class="text-xs text-wa-secondary hover:text-red-500 transition-colors px-2 py-1">Limpar</button>
      </div>
      <div ref=${logRef} class="flex-1 bg-wa-panel rounded border border-wa-border overflow-y-auto font-mono text-xs p-2 min-h-0" style="height: 60vh;">
        ${filtered.length === 0
          ? html`<div class="text-wa-secondary text-center py-8">Nenhum log ainda...</div>`
          : filtered.map((log, i) => html`
            <div key=${i} class="flex gap-2 py-0.5 hover:bg-wa-hover leading-tight">
              <span class="text-wa-secondary shrink-0">${log.ts}</span>
              <span class="shrink-0 w-16 ${LEVEL_COLORS[log.level] || 'text-wa-secondary'}">${log.level}</span>
              <span class="text-wa-secondary shrink-0">${log.name}</span>
              <span class="text-wa-text break-all">${log.message}</span>
            </div>`)}
      </div>
    </div>
  `;
}

// ── Settings drawer: the system switches that decide whether the AI answers ──
function SettingsBar({ phone, state, onChanged }) {
  const [busy, setBusy] = useState(false);
  async function setSandboxAi(v) {
    setBusy(true);
    const res = await sandboxSetAutoReply(v);
    setBusy(false);
    if (res && res.ok) onChanged({ sandbox_auto_reply: !!res.data.sandbox_auto_reply });
  }
  async function setContact(v) {
    setBusy(true);
    if (!state.contact_exists) {
      // No contact yet: the session call creates it with the chosen AI state
      // (the number is already a sandbox number, so no takeover prompt).
      const res = await sandboxSession(phone, true, v);
      setBusy(false);
      if (res && res.ok) onChanged({ ai_enabled: v, contact_exists: true, contact_id: res.data.contact_id || null });
      return;
    }
    const res = await toggleContactAI(phone, v);
    setBusy(false);
    if (res && res.ok) onChanged({ ai_enabled: !!res.data.ai_enabled });
  }
  const systemOn = !!state.auto_reply || !!state.sandbox_auto_reply;
  const answers = systemOn && state.ai_enabled;
  const sandboxTip = state.auto_reply
    ? 'A IA do sistema já está ligada para todos os números (Painel → Agente → Responder automaticamente), então esta chave não muda nada agora.'
    : 'Vale só para os números simulados aqui no Sandbox. Os clientes reais do WhatsApp continuam seguindo "Responder automaticamente" do painel, que está desligado.';
  return html`
    <div class="flex flex-wrap items-center gap-x-[18px] gap-y-[6px] px-[14px] py-[8px] bg-wa-bg border-b border-wa-border text-[12.5px] text-wa-text">
      <label class="inline-flex items-center gap-[6px] cursor-pointer select-none" title=${sandboxTip}>
        <input type="checkbox" class="accent-wa-teal" disabled=${busy || !!state.auto_reply}
          checked=${systemOn} onChange=${(e) => setSandboxAi(e.target.checked)} />
        IA ligada no Sandbox
        <span class="inline-flex items-center justify-center w-[15px] h-[15px] rounded-full border border-wa-secondary text-wa-secondary text-[10px] leading-none cursor-help" aria-label=${sandboxTip}>?</span>
        ${state.auto_reply ? html`<span class="text-wa-secondary">(ligada para todos no painel)</span>` : null}
      </label>
      <label class="inline-flex items-center gap-[6px] cursor-pointer select-none" title="O mesmo botão de IA da conversa no painel. Vale só para este número.">
        <input type="checkbox" class="accent-wa-teal" disabled=${busy} checked=${!!state.ai_enabled}
          onChange=${(e) => setContact(e.target.checked)} />
        IA desta conversa ligada
      </label>
      <span class="text-wa-secondary">
        ${answers ? 'A IA vai responder este número.' : 'A IA não vai responder: só o atendimento manual.'}
      </span>
      <a href="/painel?aba=agente#auto-reply" class="text-wa-teal hover:underline ml-auto">Mais configurações</a>
    </div>
  `;
}

// ── Sandbox ────────────────────────────────────────────────────────
// The Sandbox is the customer's phone. Everything typed here is delivered to
// /api/webhook in GOWA's payload shape (the same endpoint GOWA uses), so the
// app treats it as a real WhatsApp message. What the business sends back to
// this number is diverted by the server before reaching GOWA and arrives
// here as `sandbox_event`. Private notes, transcriptions and tool calls are
// never sent to the customer, so they never show up here.

export function Sandbox({ onBack }) {
  const [phoneInput, setPhoneInput] = useState(() => localStorage.getItem(STORAGE_KEY) || SANDBOX_DEFAULT_PHONE);
  const [customerName, setCustomerName] = useState(() => localStorage.getItem(NAME_KEY) || 'Cliente Teste');
  const [phone, setPhone] = useState('');
  const [thread, setThread] = useState([]);
  const [typing, setTyping] = useState(false);
  const [info, setInfo] = useState({ auto_reply: false, sandbox_auto_reply: false, ai_enabled: true, contact_exists: false, bot_name: '' });
  const [error, setError] = useState('');
  const [confirmTakeover, setConfirmTakeover] = useState(null);
  const [clearOpen, setClearOpen] = useState(false);
  const [startAi, setStartAi] = useState(true);
  const [showLogs, setShowLogs] = useState(false);
  const [showSettings, setShowSettings] = useState(true);
  const [input, setInput] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [menu, setMenu] = useState(null);
  const [recording, setRecording] = useState(false);
  const [recordSecs, setRecordSecs] = useState(0);
  const [attachOpen, setAttachOpen] = useState(false);
  const phoneRef = useRef('');
  const chatRef = useRef(null);
  const fileRef = useRef(null);
  const docRef = useRef(null);
  const typingTimer = useRef(null);
  const composing = useRef(false);
  const recorderRef = useRef(null);
  const recTimer = useRef(null);
  phoneRef.current = phone;

  const loadHistory = useCallback(async (p) => {
    const res = await sandboxHistory(p);
    if (!res.ok || phoneRef.current !== p) return;
    setThread(historyToThread(res.data.messages || []));
    setInfo({
      auto_reply: !!res.data.auto_reply,
      sandbox_auto_reply: !!res.data.sandbox_auto_reply,
      ai_enabled: !!res.data.ai_enabled,
      contact_exists: !!res.data.contact_exists,
      contact_id: res.data.contact_id || null,
      bot_name: res.data.bot_name || '',
    });
  }, []);

  // aiEnabled is sent only when the person clicks "Usar este número"; reconnecting
  // on page load must not overwrite the AI switch of an existing conversation.
  async function connect(p, force = false, aiEnabled = undefined) {
    const digits = (p || '').replace(/\D/g, '');
    setError('');
    const res = await sandboxSession(digits, force, aiEnabled);
    if (!res.ok) {
      if (res.error_code === 'real_conversation') setConfirmTakeover(digits);
      else setError(res.error || 'Não foi possível iniciar o Sandbox.');
      return;
    }
    localStorage.setItem(STORAGE_KEY, digits);
    setConfirmTakeover(null);
    setThread([]);
    setPhone(digits);
    phoneRef.current = digits;
    await loadHistory(digits);
  }

  useEffect(() => { connect(phoneInput); }, []);

  // Business → customer traffic (diverted from GOWA by the server).
  useEffect(() => {
    function onEvent(e) {
      const ev = e.detail;
      if (!ev || ev.phone !== phoneRef.current) return;
      if (ev.kind === 'presence') { setTyping(ev.state === 'composing'); return; }
      if (ev.kind === 'message' || ev.kind === 'media') setTyping(false);
      setThread(prev => applySandboxEvent(prev, ev));
    }
    window.addEventListener('whatsbot:sandbox', onEvent);
    return () => window.removeEventListener('whatsbot:sandbox', onEvent);
  }, []);

  // Panel-side changes to the switches (other tab, contact screen).
  useEffect(() => {
    const t = setInterval(() => {
      const p = phoneRef.current;
      if (!p || document.hidden) return;
      sandboxHistory(p).then(res => {
        if (!res.ok || phoneRef.current !== p) return;
        setInfo(cur => ({ ...cur, auto_reply: !!res.data.auto_reply, sandbox_auto_reply: !!res.data.sandbox_auto_reply, ai_enabled: !!res.data.ai_enabled,
                          contact_exists: !!res.data.contact_exists, contact_id: res.data.contact_id || null }));
      });
    }, 5000);
    return () => clearInterval(t);
  }, []);

  // Keep the newest message in view.
  useEffect(() => {
    const el = chatRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [thread, typing]);

  // The customer is looking at the chat: business messages become "read".
  useEffect(() => {
    if (!phone || document.hidden) return;
    const unread = thread.filter(m => m.fromBusiness && m.msg_id && !m.readSent);
    if (!unread.length) return;
    setThread(prev => prev.map(m => (m.fromBusiness && !m.readSent) ? { ...m, readSent: true } : m));
    sandboxWebhook('message.ack', buildReadPayload(phone, unread.map(m => m.msg_id))).catch(() => {});
  }, [thread, phone]);

  function sendPresence(state, media = 'text') {
    if (!phoneRef.current) return;
    sandboxWebhook('chat_presence', buildPresencePayload(phoneRef.current, state, media)).catch(() => {});
  }

  function handleInput(e) {
    setInput(e.target.value);
    if (!composing.current && e.target.value.trim()) {
      composing.current = true;
      sendPresence('composing');
    }
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => {
      if (composing.current) { composing.current = false; sendPresence('paused'); }
    }, 3000);
  }

  function stopComposing() {
    clearTimeout(typingTimer.current);
    if (composing.current) { composing.current = false; sendPresence('paused'); }
  }

  async function deliver(local, event, payload) {
    setThread(prev => [...prev, local]);
    const res = await sandboxWebhook(event, payload).catch(() => ({ ok: false }));
    setThread(prev => prev.map(m => m.msg_id === local.msg_id
      ? { ...m, status: res && res.ok ? 'sent' : 'failed' } : m));
  }

  async function handleSend(e) {
    e && e.preventDefault();
    const text = input.trim();
    if (!text || !phone) return;
    stopComposing();
    setInput('');
    const msgId = newWaMessageId();
    const quoted = replyTo;
    setReplyTo(null);
    await deliver(
      { msg_id: msgId, fromBusiness: false, content: text, ts: Date.now() / 1000, status: 'sending',
        reply_to_msg_id: quoted ? quoted.msg_id : null },
      'message', buildTextPayload(phone, customerName, msgId, text, quoted ? quoted.msg_id : null),
    );
  }

  async function sendFile(file, kind) {
    if (!file || !phone) return;
    setAttachOpen(false);
    const msgId = newWaMessageId();
    const localUrl = URL.createObjectURL(file);
    const local = {
      msg_id: msgId, fromBusiness: false, ts: Date.now() / 1000, status: 'sending',
      media_type: kind, media_path: localUrl, isLocalBlob: true,
      content: kind === 'document' ? `[Documento recebido: ${file.name}]` : '',
      media_name: kind === 'document' ? file.name : null,
    };
    setThread(prev => [...prev, local]);
    const up = await sandboxUpload(phone, kind, file);
    if (!up.ok) {
      setThread(prev => prev.map(m => m.msg_id === msgId ? { ...m, status: 'failed' } : m));
      setError(up.error || 'Falha ao enviar o arquivo.');
      return;
    }
    const res = await sandboxWebhook('message',
      buildMediaPayload(phone, customerName, msgId, kind, up.data)).catch(() => ({ ok: false }));
    setThread(prev => prev.map(m => m.msg_id === msgId ? { ...m, status: res && res.ok ? 'sent' : 'failed' } : m));
  }

  async function toggleRecording() {
    if (recording) { recorderRef.current && recorderRef.current.stop(); return; }
    if (typeof window.Recorder !== 'function' || !navigator.mediaDevices) {
      setError('Gravação de áudio indisponível neste navegador (use HTTPS ou localhost).');
      return;
    }
    try {
      const rec = new window.Recorder({
        encoderPath: '/static/vendor/opus-recorder/encoderWorker.min.js',
        encoderApplication: 2048, encoderSampleRate: 48000, numberOfChannels: 1,
      });
      recorderRef.current = rec;
      rec.onstart = () => {
        setRecording(true); setRecordSecs(0);
        sendPresence('composing', 'audio');
        recTimer.current = setInterval(() => setRecordSecs(s => s + 1), 1000);
      };
      rec.ondataavailable = (blob) => {
        setRecording(false); clearInterval(recTimer.current);
        sendPresence('paused', 'audio');
        if (blob && blob.size) sendFile(new File([blob], 'voice.ogg', { type: 'audio/ogg' }), 'audio');
      };
      rec.onstop = () => { setRecording(false); clearInterval(recTimer.current); };
      await rec.start();
    } catch (err) {
      setRecording(false);
      setError(err && err.name === 'NotAllowedError' ? 'Permissão do microfone negada.' : 'Não foi possível gravar.');
    }
  }

  async function react(m, emoji) {
    setMenu(null);
    const next = m.myReaction === emoji ? '' : emoji;
    setThread(prev => prev.map(x => x.msg_id === m.msg_id ? { ...x, myReaction: next || null } : x));
    await sandboxWebhook('message.reaction', buildReactionPayload(phone, m.msg_id, next)).catch(() => {});
  }

  async function revoke(m) {
    setMenu(null);
    setThread(prev => prev.map(x => x.msg_id === m.msg_id ? { ...x, revoked: true } : x));
    await sandboxWebhook('message.revoked', buildRevokePayload(phone, m.msg_id)).catch(() => {});
  }

  // mode: 'screen' = só a tela do Sandbox; 'history' = Sandbox + histórico no WhatsBot;
  // 'contact' = tudo e apaga o contato (recriado do zero na próxima mensagem).
  async function handleClear(mode) {
    setClearOpen(false);
    if (!phone) return;
    if (mode !== 'screen') {
      const res = await sandboxClear(phone, mode === 'contact');
      if (!res.ok) { setError(res.error || 'Não foi possível limpar a conversa.'); return; }
      setInfo(cur => ({ ...cur, ...(mode === 'contact' ? { contact_exists: false, contact_id: null } : {}) }));
    }
    setThread([]);
  }

  async function handleRelease() {
    if (!phone) return;
    if (!confirm('Parar de simular este número? As próximas respostas para ele voltam a ir para o WhatsApp de verdade.')) return;
    await sandboxRelease(phone);
    setPhone('');
    setThread([]);
  }

  const botName = info.bot_name || 'WhatsBot';

  function bubble(m, i) {
    const mine = !m.fromBusiness;
    const prev = thread[i - 1];
    const first = !prev || prev.fromBusiness !== m.fromBusiness;
    const sep = (!prev || !isSameDay(prev.ts, m.ts))
      ? html`<div key=${'d' + i} class="flex justify-center my-[10px]"><span class="bg-wa-panel text-wa-secondary text-[12px] px-[12px] py-[5px] rounded-[7px] shadow-sm">${formatDateSeparator(m.ts)}</span></div>`
      : null;
    const quoted = m.reply_to_msg_id ? thread.find(x => x.msg_id === m.reply_to_msg_id) : null;
    const src = m.isLocalBlob ? m.media_path : '/' + m.media_path;
    const caption = mediaCaptionOf(m.content);
    const ticks = mine ? (
      m.status === 'failed' ? html`<${FailedIcon} />`
        : m.status === 'sending' ? html`<${ClockIcon} />`
        : m.status === 'read' ? html`<${DoubleCheckIcon} />`
        : m.status === 'delivered' ? html`<${DoubleCheckIcon} color="#92a58c" />`
        : html`<${SingleCheckIcon} />`
    ) : '';
    let body;
    if (m.revoked) {
      body = html`<span class="italic text-wa-secondary text-[13px]">🚫 ${mine ? 'Você apagou esta mensagem' : 'Esta mensagem foi apagada'}</span>`;
    } else if (m.media_type === 'image' && m.media_path) {
      body = html`<img src=${src} class="block rounded-[4px] max-w-full max-h-[300px] mb-1" style="min-width:120px" />
        ${caption ? html`<span dangerouslySetInnerHTML=${{ __html: formatWhatsApp(caption) }}></span>` : null}`;
    } else if (m.media_type === 'audio' && m.media_path) {
      body = html`<${AudioPlayer} src=${m.media_path} isLocalBlob=${m.isLocalBlob} />`;
    } else if (m.media_type === 'video' && m.media_path) {
      body = html`<video controls preload="metadata" src=${src} class="rounded-[4px] max-w-full max-h-[320px] mb-1"></video>
        ${caption ? html`<span dangerouslySetInnerHTML=${{ __html: formatWhatsApp(caption) }}></span>` : null}`;
    } else if (m.media_type === 'document' && m.media_path) {
      body = html`<a href=${src} target="_blank" rel="noopener" download=${documentName(m)}
          class="inline-flex items-center gap-1 text-wa-teal text-[13px] underline break-all">📄 ${documentName(m)}</a>
        ${caption ? html`<span class="block mt-1" dangerouslySetInnerHTML=${{ __html: formatWhatsApp(caption) }}></span>` : null}`;
    } else if (['image', 'audio', 'video', 'sticker', 'document'].includes(m.media_type) && !m.media_path) {
      // The server did not keep this file (download policy or Files screen).
      const label = { image: '📷 Foto', audio: '🎤 Áudio', video: '🎬 Vídeo', sticker: '🪧 Figurinha', document: '📄 ' + documentName(m) }[m.media_type];
      body = html`<span class="text-wa-secondary">${label}</span>
        ${caption ? html`<span class="block" dangerouslySetInnerHTML=${{ __html: formatWhatsApp(caption) }}></span>` : null}`;
    } else {
      body = html`<span dangerouslySetInnerHTML=${{ __html: formatWhatsApp(m.content || '') }}></span>`;
    }
    const reactions = [m.myReaction, m.theirReaction].filter(Boolean);
    return [sep, html`
      <div key=${m.msg_id || i} class="flex ${mine ? 'justify-end' : 'justify-start'} ${first ? 'mt-[12px]' : 'mt-[2px]'} ${reactions.length ? 'mb-[14px]' : ''}">
        <div onContextMenu=${(e) => { e.preventDefault(); if (!m.revoked && m.msg_id) setMenu({ x: e.clientX, y: e.clientY, m }); }}
          class="wa-bubble group max-w-[75%] rounded-[7.5px] px-[9px] pt-[6px] pb-[8px] text-[14.2px] leading-[19px] whitespace-pre-wrap relative text-wa-text ${mine ? 'bg-wa-outgoing' : 'bg-wa-incoming'} ${first ? (mine ? 'msg-tail-out rounded-tr-none' : 'msg-tail-in rounded-tl-none') : ''}">
          ${!m.revoked && m.msg_id ? html`
            <button onClick=${(e) => setMenu({ x: e.clientX, y: e.clientY, m })} title="Opções da mensagem"
              class="absolute top-[2px] right-[2px] opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity rounded-full p-[1px] hover:bg-black/10 text-wa-secondary">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6z"/></svg>
            </button>` : null}
          ${quoted ? html`
            <div class="flex rounded-[4px] overflow-hidden mb-[4px]" style="background: rgba(0,0,0,0.06);">
              <div class="w-[4px] shrink-0" style="background:${quoted.fromBusiness ? '#047857' : '#1f7aec'};"></div>
              <div class="px-[8px] py-[3px] min-w-0">
                <div class="text-[12px] font-semibold truncate" style="color:${quoted.fromBusiness ? '#047857' : '#1f7aec'};">${quoted.fromBusiness ? botName : 'Você'}</div>
                <div class="text-[12.5px] text-wa-secondary truncate">${(quoted.content || (quoted.media_type ? '📎 Mídia' : '')).slice(0, 120)}</div>
              </div>
            </div>` : null}
          ${body}
          <span class="float-right ml-[8px] mt-[4px] text-[11px] leading-[15px] whitespace-nowrap text-wa-secondary inline-flex items-center gap-[3px]">${formatBubbleTime(m.ts)}${ticks}</span>
          ${reactions.length ? html`
            <span class="absolute -bottom-[11px] ${mine ? 'right-[6px]' : 'left-[6px]'} bg-wa-panel border border-wa-border rounded-full px-[5px] py-[1px] text-[12px] leading-[16px] shadow-sm">${reactions.join('')}</span>` : null}
        </div>
      </div>`];
  }

  return html`
    <div class="flex flex-col h-full">
      <div class="flex flex-wrap items-center gap-[10px] pl-[14px] pr-[60px] py-[8px] bg-wa-panel border-b border-wa-border shrink-0">
        ${onBack ? html`<button onClick=${onBack} title="Voltar para o início" aria-label="Voltar para o início"
          class="w-[32px] h-[32px] flex items-center justify-center rounded-full hover:bg-wa-hover transition-colors shrink-0 text-wa-secondary">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M12 4l1.4 1.4L7.8 11H20v2H7.8l5.6 5.6L12 20l-8-8 8-8z"/></svg>
        </button>` : null}
        <span class="text-[13px] font-semibold text-wa-text uppercase tracking-wide shrink-0">Sandbox</span>
        <form class="flex flex-wrap items-center gap-[8px] min-w-0" onSubmit=${(e) => { e.preventDefault(); connect(phoneInput, false, startAi); }}>
          <label class="text-[12px] text-wa-secondary">Número do cliente</label>
          <input type="text" value=${phoneInput} onInput=${(e) => setPhoneInput(e.target.value)} placeholder=${SANDBOX_DEFAULT_PHONE}
            class="wa-field border border-wa-border rounded px-[8px] py-[4px] text-[13px] w-[150px] focus:border-wa-teal focus:outline-none" />
          <label class="text-[12px] text-wa-secondary">Nome</label>
          <input type="text" value=${customerName} onInput=${(e) => { setCustomerName(e.target.value); localStorage.setItem(NAME_KEY, e.target.value); }}
            class="wa-field border border-wa-border rounded px-[8px] py-[4px] text-[13px] w-[130px] focus:border-wa-teal focus:outline-none" />
          <label class="inline-flex items-center gap-[5px] text-[12px] text-wa-secondary cursor-pointer select-none"
            title="Define se a IA responde esta conversa. Vale quando você clica em Usar este número; depois dá para mudar em Configurações.">
            <input type="checkbox" class="accent-wa-teal" checked=${startAi} onChange=${(e) => setStartAi(e.target.checked)} />
            IA da conversa ligada
          </label>
          <button type="submit" class="text-[12px] text-white bg-wa-teal rounded px-[10px] py-[5px] hover:opacity-90">Usar este número</button>
        </form>
        <div class="flex-1"></div>
        <button onClick=${() => setShowSettings(s => !s)} class="text-[12px] text-wa-secondary hover:text-wa-text border border-wa-border rounded px-[10px] py-[4px]">Configurações</button>
        <button onClick=${() => setShowLogs(true)} class="text-[12px] text-wa-secondary hover:text-wa-text border border-wa-border rounded px-[10px] py-[4px]">Logs</button>
        ${phone ? html`
          ${info.contact_id ? html`<a href=${`/contacts/${info.contact_id}`} target="_blank" rel="noopener"
            class="text-[12px] text-wa-secondary hover:text-wa-text border border-wa-border rounded px-[10px] py-[4px]">Abrir no painel</a>` : null}
          <button onClick=${() => setClearOpen(true)} class="text-[12px] text-wa-secondary hover:text-red-500 border border-wa-border rounded px-[10px] py-[4px]">Limpar conversa</button>
          <button onClick=${handleRelease} class="text-[12px] text-wa-secondary hover:text-red-500 border border-wa-border rounded px-[10px] py-[4px]">Parar de simular</button>
        ` : null}
      </div>
      ${showSettings && phone ? html`<${SettingsBar} phone=${phone} state=${info} onChanged=${(d) => setInfo(cur => ({ ...cur, ...d }))} />` : null}
      ${error ? html`<div class="px-[14px] py-[6px] text-[12.5px] bg-red-50 text-red-700 border-b border-red-200 flex items-center gap-2">
        <span class="flex-1">${error}</span><button onClick=${() => setError('')} class="text-red-700">×</button></div>` : null}

      ${!phone ? html`
        <div class="wa-empty-bg flex-1 flex items-center justify-center p-6 text-center text-wa-secondary text-[14px]">
          Informe um número e clique em "Usar este número" para simular um cliente do WhatsApp.
        </div>
      ` : html`
        <div class="flex-1 min-h-0 flex justify-center bg-wa-bg">
          <div class="flex flex-col w-full max-w-[720px] min-h-0 border-x border-wa-border">
            <div class="h-[59px] flex items-center px-4 bg-wa-panel border-b border-wa-border shrink-0">
              <div class="w-[40px] h-[40px] rounded-full overflow-hidden shrink-0 mr-[13px]"><${DefaultAvatar} size=${40} /></div>
              <div class="min-w-0">
                <div class="text-wa-text text-[16px] leading-tight truncate">${botName}</div>
                <div class="text-[13px] leading-tight ${typing ? 'text-wa-teal' : 'text-wa-secondary'}">
                  ${typing ? 'digitando...' : `você é ${customerName || 'o cliente'} (+${phone})`}
                </div>
              </div>
            </div>
            <div ref=${chatRef} class="flex-1 min-h-0 overflow-y-auto wa-scrollbar wa-chat-pattern py-2 px-[5%]">
              ${thread.length === 0 ? html`
                <div class="flex justify-center mt-6"><span class="bg-wa-panel text-wa-secondary text-[12.5px] px-[12px] py-[6px] rounded-[7px] shadow-sm text-center max-w-[420px]">
                  Esta é a tela do cliente. O que você enviar aqui chega ao WhatsBot-Lite exatamente como uma mensagem do WhatsApp.
                </span></div>` : thread.map(bubble)}
            </div>
            ${replyTo ? html`
              <div class="flex items-center gap-2 px-[14px] py-[6px] bg-wa-panel border-t border-wa-border text-[12.5px]">
                <div class="w-[4px] self-stretch rounded" style="background:${replyTo.fromBusiness ? '#047857' : '#1f7aec'};"></div>
                <div class="flex-1 min-w-0 truncate text-wa-secondary">Respondendo: ${replyTo.content || '📎 Mídia'}</div>
                <button onClick=${() => setReplyTo(null)} class="text-wa-secondary hover:text-wa-text text-[18px] leading-none">×</button>
              </div>` : null}
            <form onSubmit=${handleSend} class="flex items-end gap-[8px] px-[10px] py-[8px] bg-wa-panel shrink-0 relative">
              <button type="button" onClick=${() => setAttachOpen(o => !o)} class="p-[8px] text-wa-icon hover:text-wa-text" title="Anexar"><${AttachIcon} /></button>
              ${attachOpen ? html`
                <div class="absolute bottom-[54px] left-[10px] bg-wa-panel border border-wa-border rounded-lg shadow-lg py-1 z-10 text-[13.5px] text-wa-text">
                  <button type="button" class="block w-full text-left px-4 py-2 hover:bg-wa-hover" onClick=${() => fileRef.current && fileRef.current.click()}>📷 Foto ou vídeo</button>
                  <button type="button" class="block w-full text-left px-4 py-2 hover:bg-wa-hover" onClick=${() => docRef.current && docRef.current.click()}>📄 Documento</button>
                </div>` : null}
              <input ref=${fileRef} type="file" accept="image/*,video/*" class="hidden"
                onChange=${(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) sendFile(f, f.type.startsWith('video/') ? 'video' : 'image'); }} />
              <input ref=${docRef} type="file" class="hidden"
                onChange=${(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) sendFile(f, 'document'); }} />
              ${recording ? html`
                <div class="flex-1 flex items-center gap-2 px-3 py-[9px] text-[14px] text-red-500">● Gravando ${Math.floor(recordSecs / 60)}:${String(recordSecs % 60).padStart(2, '0')}</div>
              ` : html`
                <textarea rows="1" value=${input} onInput=${handleInput} onBlur=${stopComposing}
                  onKeyDown=${(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); } }}
                  placeholder="Mensagem do cliente" class="wa-field flex-1 resize-none rounded-[8px] px-[12px] py-[9px] text-[15px] max-h-[120px] focus:outline-none"></textarea>
              `}
              ${input.trim() && !recording
                ? html`<button type="submit" class="p-[8px] text-wa-icon hover:text-wa-teal" title="Enviar"><${SendIcon} /></button>`
                : html`<button type="button" onClick=${toggleRecording} class="p-[8px] ${recording ? 'text-red-500' : 'text-wa-icon hover:text-wa-text'}" title=${recording ? 'Parar e enviar' : 'Gravar áudio'}>${recording ? html`<${StopIcon} />` : html`<${MicIcon} />`}</button>`}
            </form>
          </div>
        </div>
      `}

      ${menu ? html`
        <div class="fixed inset-0 z-[120]" onClick=${() => setMenu(null)}>
          <div class="absolute bg-wa-panel border border-wa-border rounded-lg shadow-xl py-1 text-[13.5px] text-wa-text min-w-[180px]"
            style=${`left:${Math.min(menu.x, window.innerWidth - 220)}px; top:${Math.min(menu.y, window.innerHeight - 200)}px;`}
            onClick=${(e) => e.stopPropagation()}>
            <div class="flex gap-1 px-2 py-1 border-b border-wa-border">
              ${QUICK_REACTIONS.map(em => html`<button key=${em} onClick=${() => react(menu.m, em)}
                class="text-[18px] rounded-full px-1 hover:bg-wa-hover ${menu.m.myReaction === em ? 'bg-wa-hover' : ''}">${em}</button>`)}
            </div>
            <button class="block w-full text-left px-4 py-2 hover:bg-wa-hover" onClick=${() => { setReplyTo(menu.m); setMenu(null); }}>Responder</button>
            ${!menu.m.fromBusiness ? html`<button class="block w-full text-left px-4 py-2 hover:bg-wa-hover text-red-500" onClick=${() => revoke(menu.m)}>Apagar para todos</button>` : null}
          </div>
        </div>` : null}

      ${clearOpen ? html`
        <div class="fixed inset-0 z-[130] bg-black/40 flex items-center justify-center" onClick=${() => setClearOpen(false)}>
          <div class="bg-wa-panel rounded-lg shadow-xl w-[440px] max-w-[92vw] p-[22px] text-wa-text" onClick=${(e) => e.stopPropagation()}>
            <div class="text-[15px] font-semibold mb-3">Limpar conversa</div>
            <div class="flex flex-col gap-2">
              <button onClick=${() => handleClear('screen')} class="text-left border border-wa-border rounded-lg px-4 py-3 hover:bg-wa-hover">
                <div class="text-[14px] font-medium">Limpar somente no Sandbox</div>
                <div class="text-[12.5px] text-wa-secondary">Esvazia só a tela de teste. O histórico continua no WhatsBot.</div>
              </button>
              <button onClick=${() => handleClear('history')} class="text-left border border-wa-border rounded-lg px-4 py-3 hover:bg-wa-hover">
                <div class="text-[14px] font-medium">Limpar no Sandbox e no WhatsBot</div>
                <div class="text-[12.5px] text-wa-secondary">Apaga as mensagens aqui e no WhatsBot. O contato é mantido.</div>
              </button>
              <button onClick=${() => handleClear('contact')} class="text-left border border-red-300 rounded-lg px-4 py-3 hover:bg-wa-hover">
                <div class="text-[14px] font-medium text-red-500">Limpar nos dois e apagar o contato</div>
                <div class="text-[12.5px] text-wa-secondary">Apaga tudo de uma vez. O contato nasce do zero na próxima mensagem.</div>
              </button>
            </div>
            <div class="flex justify-end mt-3">
              <button onClick=${() => setClearOpen(false)} class="px-4 py-2 rounded-full text-wa-teal text-[14px] hover:bg-wa-teal/10">Cancelar</button>
            </div>
          </div>
        </div>` : null}

      ${confirmTakeover ? html`
        <div class="fixed inset-0 z-[130] bg-black/40 flex items-center justify-center" onClick=${() => setConfirmTakeover(null)}>
          <div class="bg-wa-panel rounded-lg shadow-xl w-[420px] max-w-[92vw] p-[22px] text-wa-text" onClick=${(e) => e.stopPropagation()}>
            <div class="text-[15px] font-semibold mb-2">Este número já tem uma conversa real</div>
            <p class="text-[13.5px] text-wa-secondary mb-4">Se você continuar, tudo o que for enviado para +${confirmTakeover} (pela IA ou pelo painel) vai para o Sandbox e não para o WhatsApp, até você clicar em "Parar de simular".</p>
            <div class="flex justify-end gap-2">
              <button onClick=${() => setConfirmTakeover(null)} class="px-4 py-2 rounded-full text-wa-teal text-[14px] hover:bg-wa-teal/10">Cancelar</button>
              <button onClick=${() => connect(confirmTakeover, true, startAi)} class="px-4 py-2 rounded-full bg-wa-teal text-white text-[14px] hover:opacity-90">Simular mesmo assim</button>
            </div>
          </div>
        </div>` : null}

      ${showLogs ? html`
        <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick=${() => setShowLogs(false)}>
          <div class="bg-wa-bg rounded-lg shadow-xl border border-wa-border w-[90vw] max-w-[900px] p-4" onClick=${(e) => e.stopPropagation()}>
            <${LogPanel} />
            <div class="flex justify-end mt-2">
              <button onClick=${() => setShowLogs(false)} class="text-[13px] text-wa-secondary hover:text-wa-text px-3 py-1">Fechar</button>
            </div>
          </div>
        </div>` : null}
    </div>
  `;
}
