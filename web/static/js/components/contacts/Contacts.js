import { h } from 'preact';
import { useState, useEffect, useRef, useCallback, useMemo } from 'preact/hooks';
import htm from 'htm';
import { getContacts, getContact, getContactMessages, markAsRead, markAsUnread, toggleContactAI, getTags, deleteContact, archiveContact, pinContact, checkPhone, lookupContactByPhone, updateContactTags, createTag } from '../../services/api.js';
import { ContactList } from './ContactList.js';
import { ContactDetail } from './ContactDetail.js';
import { useConversationSearch } from './ConversationSearch.js';
import { ContactInfoPanel } from './ContactInfoPanel.js';
import { ContextMenu } from './ContextMenu.js';
import { StartChatWarningModal } from './StartChatWarningModal.js';
import { formatPhoneDisplay } from './utils.js';
import { privacyFromConfig, maskPhone } from '../../utils/privacy.js';
import { sameMessage, findDuplicateIndex } from '../../services/messages.js';
import { applyContactListEvent, withGroupName, withGroupNames } from '../../services/contactListEvents.js';
import nav from '../../utils/navigation.js';
import { filterUnreadContacts } from '../../utils/unreadContacts.js';
import { confirmBulk } from '../../utils/bulkConfirm.js';

// Back to the contact list. Installed app: jump down the history stack (like the system
// back button) instead of pushing a new "/" entry; the web version keeps the push.
function goToContactList() {
  if (!nav.goToRoot()) history.pushState(null, '', '/');
}

const html = htm.bind(h);

// Opening a conversation loads only its newest page; older/newer pages are
// fetched on demand (scroll, search hit, quoted message). Keeping the window
// small is what makes a 5000 message group open as fast as a 15 message chat.
const PAGE_LIMIT = 100;

// Failed sends are kept in the DB; give them the local ids the retry button needs.
function hydrateMessages(list) {
  return (list || []).map(m => (
    m.status === 'failed' ? { ...m, _localId: `loaded_${m.ts}`, _status: 'failed' } : m
  ));
}

// Dedupe rules live in services/messages.js (msg_id first; content window only as fallback).

// ── Main Component ───────────────────────────────────────────────

export function Contacts({ newMessage, chatPresence, contactInfoUpdated, tagsChanged, contactTagsUpdated, contactAiToggled, messagesRead, messageStatus, messageAction, messageReaction, mediaUpdated, avatarUpdated, groupParticipantsChanged, initialContactId, initialMessageId, wsConnected, wsResyncNonce = 0, contactListEvent = null, homeSignal = 0, config, onConfigSave, onUnreadChange }) {
  const [contacts, setContacts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  // Conversations opened while the unread filter is on: they stay listed after being read
  // (so they can be marked unread again) until the filter is toggled off and on.
  const [keptUnread, setKeptUnread] = useState(() => new Set());
  const keptUnreadRef = useRef(keptUnread);
  keptUnreadRef.current = keptUnread;
  useEffect(() => { setSelectedPhones([]); setKeptUnread(new Set()); }, [unreadOnly]);
  const [selected, setSelected] = useState(null);
  const conversationSearch = useConversationSearch(selected);
  const searchScopeActive = !!selected && conversationSearch.phone === selected;
  const searchPanelVisible = !!selected && conversationSearch.visible;
  const searchPanelRef = useRef(false);
  searchPanelRef.current = searchPanelVisible;
  const hideSearchRef = useRef(null);
  hideSearchRef.current = conversationSearch.hide;
  const [scrollToMsg, setScrollToMsg] = useState(null);  // DB id of a message to focus on open (search hit)
  const [contactData, setContactData] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const detailReq = useRef(0);          // id of the newest detail request (stale replies are dropped)
  const detailAbort = useRef(null);     // aborts the previous contact's request on switch
  const listReq = useRef(0);            // same guard for the contact list
  const loadingMoreRef = useRef(false); // one older/newer page fetch at a time
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [loadingNewer, setLoadingNewer] = useState(false);
  const contactDataRef = useRef(null);
  const scrollToMsgRef = useRef(null);
  const jumpToMessageRef = useRef(() => false);
  const [showInfoPanel, setShowInfoPanel] = useState(false);
  const openInfoAfterSelect = useRef(false);
  const [sidebarHidden, setSidebarHidden] = useState(false);
  const [ctxMenu, setCtxMenu] = useState(null);
  const [typingState, setTypingState] = useState({});  // { phone: 'text'|'audio'|null }
  const [showArchived, setShowArchived] = useState(false);
  const [globalTags, setGlobalTags] = useState({});
  const [checkingPhone, setCheckingPhone] = useState(false);
  const [checkPhoneError, setCheckPhoneError] = useState(null);
  const [startChatPhone, setStartChatPhone] = useState(null);  // pending 'start conversation' confirmation
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedPhones, setSelectedPhones] = useState([]);
  const pendingWsMessages = useRef({});
  // Buffer renames only for requests already in flight. Later requests get
  // the persisted name, including any changes missed while disconnected.
  const pendingGroupNames = useRef({ list: {}, detail: {} });
  const groupNamesSeen = useRef(contactListEvent);
  const selectedRef = useRef(null);
  const typingTimers = useRef({});
  const contactsRef = useRef([]);
  const filterKey = JSON.stringify([search, showArchived]);
  const filterKeyRef = useRef(filterKey);
  const loadedFilterKeyRef = useRef(null);
  // Invalidate old requests immediately, including the search debounce window.
  if (filterKeyRef.current !== filterKey) {
    filterKeyRef.current = filterKey;
    loadedFilterKeyRef.current = null;
    listReq.current++;
  }
  useEffect(() => { setSelectedPhones([]); }, [filterKey]);
  const lastResolvedId = useRef(null);
  const triedArchivedRef = useRef(false);
  const pageVisibleRef = useRef(!document.hidden);

  // Installed app: the contact info panel gets its own history entry so the phone's back
  // button closes just the panel instead of leaving the conversation.
  useEffect(() => {
    if (showInfoPanel) nav.pushOverlay('info');
    else nav.popOverlay('info');
  }, [showInfoPanel]);
  useEffect(() => {
    if (searchPanelVisible && window.matchMedia('(max-width: 1023px)').matches) nav.pushOverlay('message-search');
    else nav.popOverlay('message-search');
  }, [searchPanelVisible]);
  useEffect(() => {
    const onSearchBack = () => {
      if (searchPanelRef.current && !nav.hasOverlay('message-search') && nav.isStandalone()) {
        hideSearchRef.current?.();
      }
    };
    window.addEventListener('popstate', onSearchBack);
    return () => window.removeEventListener('popstate', onSearchBack);
  }, []);
  // Installed app: the phone's back button, from a conversation to "/", closes the conversation.
  useEffect(() => {
    const onBack = (e) => {
      if (!nav.backedToRoot(e) || selectedRef.current == null) return;
      lastResolvedId.current = null;
      setSelected(null);
    };
    window.addEventListener('popstate', onBack);
    return () => window.removeEventListener('popstate', onBack);
  }, []);
  useEffect(() => {
    const onPop = () => { if (!nav.hasOverlay('info')) setShowInfoPanel(false); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Keep refs in sync — avoids stale closures
  useEffect(() => { selectedRef.current = selected; }, [selected]);
  scrollToMsgRef.current = scrollToMsg;
  contactDataRef.current = contactData;
  useEffect(() => { contactsRef.current = contacts; }, [contacts]);

  // Notify the app shell whenever the conversation list changes so it can refresh
  // the browser-tab unread badge — covers reads that fire no WS event (e.g. the
  // operator opening a chat on this same client).
  useEffect(() => { if (onUnreadChange) onUnreadChange(); }, [contacts]);

  // Track page visibility — mark selected contact as read when tab becomes visible
  useEffect(() => {
    const handler = () => {
      const visible = !document.hidden;
      pageVisibleRef.current = visible;
      if (visible && selectedRef.current) {
        markAsRead(selectedRef.current);
        setContacts(prev => prev.map(c =>
          c.phone === selectedRef.current ? { ...c, unread_count: 0, unread_ai_count: 0, has_unread_mention: false } : c
        ));
      }
    };
    document.addEventListener('visibilitychange', handler);
    return () => document.removeEventListener('visibilitychange', handler);
  }, []);

  const handleToggleAI = useCallback(async (phone, enabled) => {
    const res = await toggleContactAI(phone, enabled);
    if (res.ok) {
      setContacts(prev => prev.map(c =>
        c.phone === phone ? { ...c, ai_enabled: res.data.ai_enabled } : c
      ));
      if (contactData && contactData.phone === phone) {
        setContactData(prev => prev ? { ...prev, ai_enabled: res.data.ai_enabled } : prev);
      }
    }
  }, [contactData]);

  const handleMarkUnread = useCallback(async (phone) => {
    const res = await markAsUnread(phone);
    if (res.ok) {
      setContacts(prev => prev.map(c =>
        c.phone === phone
          ? { ...c, unread_count: Math.max(c.unread_count || 0, 1) }
          : c
      ));
    }
  }, []);

  const handleMarkRead = useCallback(async (phone) => {
    const res = await markAsRead(phone);
    if (res.ok) {
      setContacts(prev => prev.map(c =>
        c.phone === phone ? { ...c, unread_count: 0, unread_ai_count: 0, has_unread_mention: false } : c
      ));
    }
  }, []);

  const handleArchive = useCallback(async (phone, archived) => {
    const res = await archiveContact(phone, archived);
    if (res.ok) {
      setContacts(prev => prev.filter(c => c.phone !== phone));
      if (selectedRef.current === phone) {
        setSelected(null);
        setContactData(null);
        goToContactList();
      }
    }
  }, []);

  const handleDelete = useCallback(async (phone) => {
    const res = await deleteContact(phone);
    if (res.ok) {
      setContacts(prev => prev.filter(c => c.phone !== phone));
      if (selectedRef.current === phone) {
        setSelected(null);
        setContactData(null);
        goToContactList();
      }
    }
  }, []);

  // Keep search groups first, then pinned/recency ordering within each group.
  const sortContacts = useCallback((list) => {
    return [...list].sort((a, b) => {
      const groupOrder = Number(a.search_match === 'message') - Number(b.search_match === 'message');
      if (groupOrder) return groupOrder;
      const ap = a.is_pinned ? 1 : 0;
      const bp = b.is_pinned ? 1 : 0;
      if (ap !== bp) return bp - ap;
      return (b.last_message_ts || b.updated_at || 0) - (a.last_message_ts || a.updated_at || 0);
    });
  }, []);

  const handlePin = useCallback(async (phone, pinned) => {
    const res = await pinContact(phone, pinned);
    if (res.ok) {
      setContacts(prev => sortContacts(prev.map(c =>
        c.phone === phone ? { ...c, is_pinned: res.data.pinned } : c
      )));
    }
  }, [sortContacts]);

  // ── Selection mode (bulk actions) ───────────────────────────────
  const enterSelection = useCallback(() => { setSelectionMode(true); setSelectedPhones([]); }, []);
  const exitSelection = useCallback(() => { setSelectionMode(false); setSelectedPhones([]); }, []);
  const toggleSelect = useCallback((phone) => {
    if (loadedFilterKeyRef.current !== filterKeyRef.current) return;
    setSelectedPhones(prev => prev.includes(phone)
      ? prev.filter(p => p !== phone)
      : [...prev, phone]);
  }, []);
  const selectAllContacts = useCallback(() => {
    if (loadedFilterKeyRef.current !== filterKeyRef.current) return;
    // getContacts returns the complete filtered result, not a viewport/page.
    setSelectedPhones([...new Set(filterUnreadContacts(contactsRef.current, unreadOnly, keptUnreadRef.current).map(c => c.phone))]);
  }, [unreadOnly]);
  const clearSelection = useCallback(() => { setSelectedPhones([]); setSelectionMode(false); }, []);

  const handleBulkAI = useCallback(async (enabled) => {
    if (loadedFilterKeyRef.current !== filterKeyRef.current) return;
    const phones = [...selectedPhones];
    if (!phones.length) return;
    if (!(await confirmBulk(phones.length, { action: enabled ? 'Ativar a IA nas conversas' : 'Desativar a IA nas conversas' }))) return;
    await Promise.all(phones.map(p => toggleContactAI(p, enabled).catch(() => null)));
    setContacts(prev => prev.map(c =>
      phones.includes(c.phone) ? { ...c, ai_enabled: enabled } : c
    ));
    if (phones.includes(selectedRef.current)) {
      setContactData(prev => prev ? { ...prev, ai_enabled: enabled } : prev);
    }
  }, [selectedPhones]);

  const handleBulkArchive = useCallback(async () => {
    if (loadedFilterKeyRef.current !== filterKeyRef.current) return;
    const phones = [...selectedPhones];
    if (!phones.length) return;
    const archived = !showArchivedRef.current; // archive when viewing inbox, unarchive when viewing archived
    if (!(await confirmBulk(phones.length, { action: archived ? 'Arquivar conversas' : 'Desarquivar conversas' }))) return;
    await Promise.all(phones.map(p => archiveContact(p, archived).catch(() => null)));
    setContacts(prev => prev.filter(c => !phones.includes(c.phone)));
    if (phones.includes(selectedRef.current)) {
      setSelected(null);
      setContactData(null);
      goToContactList();
    }
    exitSelection();
  }, [selectedPhones, exitSelection]);

  // Create a new global tag and add it to the sidebar's tag map. Returns true on
  // success so the caller (context menu / bulk menu) can then apply it.
  const handleCreateTag = useCallback(async (name, color) => {
    const res = await createTag(name, color);
    if (res.ok) {
      setGlobalTags(prev => ({ ...prev, [name]: { color } }));
      return true;
    }
    return false;
  }, []);

  // Apply a list of {phone, tags} results to the sidebar + open chat.
  const applyTagResults = useCallback((results) => {
    const map = Object.fromEntries(results.map(r => [r.phone, r.tags]));
    setContacts(prev => prev.map(c => map[c.phone] ? { ...c, tags: map[c.phone] } : c));
    if (map[selectedRef.current]) {
      setContactData(prev => prev ? { ...prev, tags: map[selectedRef.current] } : prev);
    }
  }, []);

  const _selectedTargets = useCallback(() => {
    if (loadedFilterKeyRef.current !== filterKeyRef.current) return [];
    const current = contactsRef.current;
    return [...selectedPhones].map(p => current.find(c => c.phone === p)).filter(Boolean);
  }, [selectedPhones]);

  // Toggle a tag across all selected: if every selected conversation already has
  // it, remove it from all; otherwise add it to all (keeping those that had it).
  // Repeated clicks cycle add → remove → add …
  const handleBulkTag = useCallback(async (tagName) => {
    const targets = _selectedTargets();
    if (!targets.length) return;
    const allHave = targets.every(c => (c.tags || []).includes(tagName));
    if (!(await confirmBulk(targets.length, { action: allHave ? `Remover a tag "${tagName}"` : `Adicionar a tag "${tagName}"` }))) return;
    const results = await Promise.all(targets.map(async (c) => {
      const tags = Array.isArray(c.tags) ? c.tags : [];
      const next = allHave
        ? tags.filter(t => t !== tagName)
        : (tags.includes(tagName) ? tags : [...tags, tagName]);
      if (next.length === tags.length) return { phone: c.phone, tags };
      const res = await updateContactTags(c.phone, next).catch(() => null);
      return { phone: c.phone, tags: (res && res.ok) ? res.data.tags : tags };
    }));
    applyTagResults(results);
  }, [_selectedTargets, applyTagResults]);

  // Remove all tags from all selected conversations.
  const handleBulkRemoveAllTags = useCallback(async () => {
    const targets = _selectedTargets();
    if (!targets.length) return;
    if (!(await confirmBulk(targets.length, { action: 'Remover todas as tags' }))) return;
    const results = await Promise.all(targets.map(async (c) => {
      const tags = Array.isArray(c.tags) ? c.tags : [];
      if (!tags.length) return { phone: c.phone, tags };
      const res = await updateContactTags(c.phone, []).catch(() => null);
      return { phone: c.phone, tags: (res && res.ok) ? res.data.tags : [] };
    }));
    applyTagResults(results);
  }, [_selectedTargets, applyTagResults]);

  // Pin/unpin all selected at once (pinned ones sort to the top).
  const handleBulkPin = useCallback(async (pinned) => {
    if (loadedFilterKeyRef.current !== filterKeyRef.current) return;
    const phones = [...selectedPhones];
    if (!phones.length) return;
    if (!(await confirmBulk(phones.length, { action: pinned ? 'Fixar conversas' : 'Desafixar conversas' }))) return;
    await Promise.all(phones.map(p => pinContact(p, pinned).catch(() => null)));
    setContacts(prev => sortContacts(prev.map(c =>
      phones.includes(c.phone) ? { ...c, is_pinned: pinned } : c
    )));
  }, [selectedPhones, sortContacts]);

  const handleBulkMarkRead = useCallback(async () => {
    if (loadedFilterKeyRef.current !== filterKeyRef.current) return;
    const phones = [...selectedPhones];
    if (!phones.length) return;
    if (!(await confirmBulk(phones.length, { action: 'Marcar conversas como lidas' }))) return;
    await Promise.all(phones.map(p => markAsRead(p).catch(() => null)));
    setContacts(prev => prev.map(c =>
      phones.includes(c.phone) ? { ...c, unread_count: 0, unread_ai_count: 0, has_unread_mention: false } : c
    ));
  }, [selectedPhones]);

  const handleBulkMarkUnread = useCallback(async () => {
    if (loadedFilterKeyRef.current !== filterKeyRef.current) return;
    const phones = [...selectedPhones];
    if (!phones.length) return;
    if (!(await confirmBulk(phones.length, { action: 'Marcar conversas como não lidas' }))) return;
    await Promise.all(phones.map(p => markAsUnread(p).catch(() => null)));
    setContacts(prev => prev.map(c =>
      phones.includes(c.phone) ? { ...c, unread_count: Math.max(c.unread_count || 0, 1) } : c
    ));
  }, [selectedPhones]);

  // Push URL when selecting/deselecting a contact
  const selectContact = useCallback((phone, msgId = null) => {
    if (phone && phone === selectedRef.current && msgId != null) {
      // Already open: the hit may sit outside the loaded window, jump to it.
      jumpToMessageRef.current(msgId);
      return;
    }
    setScrollToMsg(msgId != null ? msgId : null);
    setSelected(phone);
    if (phone) {
      const c = contactsRef.current.find(c => c.phone === phone);
      if (c && c.id != null) {
        const path = `/contacts/${c.id}`;
        // Installed app: replace when already inside a conversation (no stack growth).
        // ⚠️ Do NOT stamp lastResolvedId here: App's initialContactId stays null (pushState fires
        // no popstate), so the resolve effect would read "URL is / but something was resolved" on
        // the next contacts refresh (e.g. the unread reset) and close the conversation just opened.
        if (!nav.openContactEntry(path)) history.pushState(null, '', path);
      }
    } else {
      goToContactList();
    }
  }, []);

  const handleSearchChange = useCallback((val) => {
    if (filterKeyRef.current === JSON.stringify([val, showArchivedRef.current])) return;
    listReq.current++;
    loadedFilterKeyRef.current = null;
    setSelectedPhones([]);
    setLoading(true);
    filterKeyRef.current = JSON.stringify([val, showArchivedRef.current]);
    setSearch(val);
    setCheckPhoneError(null);
  }, []);

  const showArchivedRef = useRef(false);
  useEffect(() => { showArchivedRef.current = showArchived; }, [showArchived]);
  const searchRef = useRef('');
  useEffect(() => { searchRef.current = search; }, [search]);

  // Only the newest list request may write state: an older, slower reply (a
  // stale search, the boot load overtaken by a WS refresh) is discarded.
  const fetchContacts = useCallback((q = '') => {
    const reqId = ++listReq.current;
    const requestedKey = JSON.stringify([q, showArchivedRef.current]);
    pendingGroupNames.current.list = {};
    setLoading(true);
    getContacts(q, showArchivedRef.current).then(res => {
      if (reqId !== listReq.current || requestedKey !== filterKeyRef.current) return;
      if (res.ok) {
        const rows = withGroupNames(res.data, pendingGroupNames.current.list);
        loadedFilterKeyRef.current = requestedKey;
        setContacts(rows);
        contactsRef.current = rows;
      }
      setLoading(false);
    }).catch(() => {
      if (reqId === listReq.current) setLoading(false);
    });
  }, []);

  // Clicking "start conversation" no longer opens the chat right away: starting
  // a chat from an unofficial API is what most often gets a number banned, so we
  // warn first and offer to send the wa.me link to the operator's own phone.
  const handleStartConversation = useCallback((normalizedPhone) => {
    if (!normalizedPhone || checkingPhone) return;
    setCheckPhoneError(null);
    setStartChatPhone(normalizedPhone);
  }, [checkingPhone]);

  // Clicking a sender's name in a group. An existing contact opens directly (the
  // conversation already exists, so there is nothing to warn about); a new one
  // goes through the same ban-risk warning as "start conversation". The lookup
  // is read-only, so a click alone never creates a contact.
  const handleOpenParticipant = useCallback(async (participantPhone) => {
    if (!participantPhone) return;
    try {
      const res = await lookupContactByPhone(participantPhone);
      if (res && res.ok && res.data && res.data.exists && res.data.contact) {
        selectContact(res.data.contact.phone);
        return;
      }
    } catch (e) {
      // A failed check must not block: fall through to the start-chat flow,
      // whose check-phone step is idempotent.
    }
    handleStartConversation(participantPhone);
  }, [selectContact, handleStartConversation]);

  const confirmStartConversation = useCallback(async (normalizedPhone) => {
    if (!normalizedPhone || checkingPhone) return;
    setStartChatPhone(null);

    setCheckingPhone(true);
    setCheckPhoneError(null);

    try {
      const res = await checkPhone(normalizedPhone);
      if (!res.ok) {
        setCheckPhoneError(res.error || 'Erro ao verificar número.');
        setCheckingPhone(false);
        return;
      }

      if (!res.data.registered) {
        setCheckPhoneError('Este número não possui WhatsApp.');
        setCheckingPhone(false);
        return;
      }

      // Number is valid — use canonical phone from API (avoids BR duplicates)
      const canonicalPhone = res.data.phone || normalizedPhone;
      setCheckingPhone(false);
      setCheckPhoneError(null);
      setSearch('');
      selectContact(canonicalPhone);
      fetchContacts();
    } catch (e) {
      setCheckPhoneError('Erro ao verificar número. Tente novamente.');
      setCheckingPhone(false);
    }
  }, [checkingPhone, selectContact, fetchContacts]);

  const handleToggleArchived = useCallback(() => {
    setShowArchived(prev => !prev);
    setSelected(null);
  }, []);

  // Initial load
  useEffect(() => { fetchContacts(); }, []);

  // Load global tags
  useEffect(() => {
    getTags().then(res => { if (res.ok) setGlobalTags(res.data); });
  }, []);

  // Reload when archive filter changes (and drop any active selection). Skipped
  // on mount: the initial load above already fetches the list.
  const archiveEffectMounted = useRef(false);
  useEffect(() => {
    if (archiveEffectMounted.current) fetchContacts(search);
    archiveEffectMounted.current = true;
    setSelectionMode(false);
    setSelectedPhones([]);
  }, [showArchived]);

  // Gear menu "Tela inicial" while a conversation is open: the URL goes back to "/" but a
  // conversation picked by click is not tied to it, so close it here. A fresh mount (coming
  // from another screen) starts with the current value and does nothing.
  const homeSeenRef = useRef(homeSignal);
  useEffect(() => {
    if (homeSignal === homeSeenRef.current) return;
    homeSeenRef.current = homeSignal;
    lastResolvedId.current = null;
    setSelected(null);
  }, [homeSignal]);

  // Resolve initialContactId → phone when contacts are loaded
  useEffect(() => {
    if (initialContactId == null) {
      // popstate back to "/" — deselect without pushing URL again
      if (lastResolvedId.current != null) {
        setSelected(null);
        lastResolvedId.current = null;
      }
      return;
    }
    // Already resolved this exact ID — skip (prevents re-selecting on contacts list refresh)
    if (initialContactId === lastResolvedId.current) return;
    if (loading) return;
    const c = contacts.find(c => c.id === initialContactId);
    if (c) {
      // Set together with `selected`: the load effect opens the page around this message.
      if (initialMessageId != null) setScrollToMsg(initialMessageId);
      setSelected(c.phone);
      lastResolvedId.current = initialContactId;
    } else if (triedArchivedRef.current !== initialContactId) {
      // Not in this list: a link to an archived conversation (from Arquivos or a
      // bookmark) has to look in the other list once before giving up.
      triedArchivedRef.current = initialContactId;
      setShowArchived(!showArchived);
    } else if (showArchived) {
      // Not in the archived list either (deleted): go back to the inbox.
      setShowArchived(false);
    }
  }, [initialContactId, contacts, loading]);

  // Debounced search (not on mount: the initial load already fetched the list)
  const searchEffectMounted = useRef(false);
  useEffect(() => {
    if (!searchEffectMounted.current) { searchEffectMounted.current = true; return; }
    const timer = setTimeout(() => fetchContacts(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  // ── Paged history ──────────────────────────────────────────────
  // contactData.messages is a WINDOW over the conversation: has_more_before /
  // has_more_after say whether older / newer messages exist on the server.

  // Merge WS messages that arrived while a page was in flight, dropping copies
  // the page already contains.
  function mergePending(base, pending) {
    if (!pending.length) return base;
    const fresh = pending.filter(m => !base.some(e => sameMessage(e, m)));
    return fresh.length ? [...base, ...fresh] : base;
  }

  // Originals cited by messages in the window but stored outside it. Keeping
  // them in a side map lets a reply render its quote and jump to it.
  const withQuoted = (prev, quoted) => (
    quoted && Object.keys(quoted).length ? { ...(prev || {}), ...quoted } : (prev || {})
  );

  const loadDetail = useCallback((phone, { around = null } = {}) => {
    if (detailAbort.current) detailAbort.current.abort();
    const controller = new AbortController();
    detailAbort.current = controller;
    const reqId = ++detailReq.current;
    pendingGroupNames.current.detail = {};

    // Buffer messages that arrive while the request is in flight.
    const preFetchBuffer = pendingWsMessages.current[phone] || [];
    pendingWsMessages.current[phone] = [];
    const isPageVisible = pageVisibleRef.current;

    return getContact(phone, isPageVisible, { limit: PAGE_LIMIT, around, signal: controller.signal })
      .then(res => {
        // A newer request (another contact, another jump) owns the screen now.
        if (reqId !== detailReq.current || selectedRef.current !== phone) return false;
        if (res && res.ok) {
          const data = withGroupName(res.data, pendingGroupNames.current.detail);
          const duringFetch = pendingWsMessages.current[phone] || [];
          const hasNewer = !!data.has_more_after;
          // While the window is not at the live edge, a WS message belongs to
          // the part not loaded yet; it is fetched when the user gets there.
          const buffered = [...preFetchBuffer, ...duringFetch];
          data.messages = hydrateMessages(mergePending(data.messages || [], hasNewer ? [] : buffered));
          data.quoted = withQuoted(null, data.quoted);
          // Behind the live edge the buffer is kept: it is applied when the
          // window reaches the latest messages again.
          pendingWsMessages.current[phone] = hasNewer ? buffered : [];
          setContactData(data);
        }
        return !!(res && res.ok);
      })
      .catch(err => {
        if (err && err.name === 'AbortError') return false;
        return false;
      })
      .finally(() => {
        if (reqId === detailReq.current) setLoadingDetail(false);
      });
  }, []);

  // The WebSocket dropped and came back (phone in the background, network change): events sent in the
  // meantime are gone for good, so reload what they would have updated. The list keeps the active search
  // and archive filter; the open conversation is refetched in place (no "Carregando…" flash).
  const resyncSeen = useRef(wsResyncNonce);
  useEffect(() => {
    if (wsResyncNonce === resyncSeen.current) return;
    resyncSeen.current = wsResyncNonce;
    fetchContacts(searchRef.current);
    const phone = selectedRef.current;
    if (phone) loadDetail(phone, { around: null });
  }, [wsResyncNonce]);

  // Update the sidebar and open group without reloading its messages. If a
  // search is active, the server also recomputes which results match.
  useEffect(() => {
    if (!contactListEvent) return;
    if (contactListEvent.type === 'history') {
      fetchContacts(searchRef.current);
      // Read-only pages: no read receipts, re-selection or jump to the live edge.
      const phone = selectedRef.current;
      const req = detailReq.current;
      const rows = contactDataRef.current?.messages || [];
      const first = rows.find(m => m._id != null);
      if (!phone) return;
      const refresh = async () => {
        let cursor = first?._id;
        const current = new Set(rows.map(m => m._id));
        for (let offset = 0; offset <= rows.length; offset += PAGE_LIMIT) {
          const args = offset ? { after: cursor } : cursor ? { around: cursor } : {};
          const res = await getContactMessages(phone, { ...args, limit: offset ? PAGE_LIMIT : PAGE_LIMIT * 2 });
          if (!res?.ok || req !== detailReq.current || phone !== selectedRef.current) return;
          const page = res.data;
          const updated = new Map(hydrateMessages(page.messages).map(m => [m._id, m]));
          const more = page.has_more_before || (first && page.messages[0]?._id !== first._id);
          const initial = offset === 0;
          setContactData(prev => {
            if (!prev || prev.phone !== phone) return prev;
            if (!prev.messages.length) return { ...prev, ...page, messages: [...updated.values()] };
            return { ...prev, messages: prev.messages.map(m => updated.get(m._id) || m),
              has_more_before: !!(prev.has_more_before || (initial && more)),
              quoted: withQuoted(prev.quoted, page.quoted) };
          });
          cursor = page.messages.at(-1)?._id;
          if (!page.has_more_after || !cursor || !current.has(cursor)) break;
        }
      };
      refresh().catch(() => {});
      return;
    }
    if (contactListEvent.type === 'group_names') {
      if (groupNamesSeen.current === contactListEvent) return;
      groupNamesSeen.current = contactListEvent;
      const { names } = contactListEvent;
      Object.assign(pendingGroupNames.current.list, names);
      Object.assign(pendingGroupNames.current.detail, names);
      setContactData(prev => withGroupName(prev, names));
    }
    const r = applyContactListEvent(contactsRef.current, contactListEvent, {
      showArchived: showArchivedRef.current, selectedPhone: selectedRef.current, search: searchRef.current,
    });
    if (r.contacts !== contactsRef.current) {
      contactsRef.current = r.contacts;
      setContacts(r.contacts);
    }
    if (r.deselect) {
      setSelected(null);
      setContactData(null);
      goToContactList();
    }
    if (r.refetch) fetchContacts(searchRef.current);
  }, [contactListEvent]);

  // Load contact detail when selected changes
  useEffect(() => {
    if (!selected) {
      if (detailAbort.current) detailAbort.current.abort();
      detailReq.current++;
      setContactData(null);
      setLoadingDetail(false);
      return;
    }
    if (openInfoAfterSelect.current) {
      openInfoAfterSelect.current = false;
      setShowInfoPanel(true);
    } else {
      setShowInfoPanel(false);
    }
    // Always show the loading state for the new contact: keeping the previous
    // conversation on screen while the next one loads made a slow response look
    // like a click that did nothing (and let a late answer land on the wrong chat).
    setLoadingDetail(true);
    setContactData(null);
    setLoadingOlder(false);
    setLoadingNewer(false);
    loadingMoreRef.current = false;
    // Unread filter on: keep this conversation listed once its badges are cleared below.
    if (unreadOnly) {
      setKeptUnread(prev => (prev.has(selected) ? prev : new Set(prev).add(selected)));
    }
    // Clear unread badges immediately in local state (only if page is visible)
    if (pageVisibleRef.current) {
      setContacts(prev => prev.map(c =>
        c.phone === selected ? { ...c, unread_count: 0, unread_ai_count: 0, has_unread_mention: false } : c
      ));
    }
    // A search hit opens the page around that message instead of the newest one.
    const target = scrollToMsgRef.current;
    loadDetail(selected, { around: target != null ? target : null });
  }, [selected]);

  // Older page: prepend the messages before the first one loaded. Returns the
  // number of messages added so the view can keep its scroll position.
  const loadOlder = useCallback(async () => {
    const phone = selectedRef.current;
    const cur = contactDataRef.current;
    if (!phone || !cur || !cur.has_more_before || loadingMoreRef.current) return 0;
    const first = (cur.messages || []).find(m => m._id != null);
    if (!first) return 0;
    const contactId = cur.id;
    loadingMoreRef.current = true;
    setLoadingOlder(true);
    const reqId = detailReq.current;
    let added = 0;
    try {
      const res = await getContactMessages(phone, { before: first._id, limit: PAGE_LIMIT });
      if (reqId !== detailReq.current || selectedRef.current !== phone) return 0;
      if (res && res.ok) {
        const older = hydrateMessages(res.data.messages);
        added = older.length;
        setContactData(prev => {
          if (!prev || prev.id !== contactId) return prev;
          const ids = new Set(prev.messages.filter(m => m._id != null).map(m => m._id));
          const fresh = older.filter(m => m._id == null || !ids.has(m._id));
          return {
            ...prev,
            messages: [...fresh, ...prev.messages],
            has_more_before: !!res.data.has_more_before,
            quoted: withQuoted(prev.quoted, res.data.quoted),
          };
        });
      }
    } catch (_) { /* transient: the user can scroll up again to retry */ }
    finally {
      loadingMoreRef.current = false;
      setLoadingOlder(false);
    }
    return added;
  }, []);

  // Newer page (after jumping to an old message): append what follows the last
  // loaded message until the live edge is reached again.
  const loadNewer = useCallback(async () => {
    const phone = selectedRef.current;
    const cur = contactDataRef.current;
    if (!phone || !cur || !cur.has_more_after || loadingMoreRef.current) return 0;
    const persisted = (cur.messages || []).filter(m => m._id != null);
    const last = persisted[persisted.length - 1];
    if (!last) return 0;
    const contactId = cur.id;
    loadingMoreRef.current = true;
    setLoadingNewer(true);
    const reqId = detailReq.current;
    let added = 0;
    try {
      const res = await getContactMessages(phone, { after: last._id, limit: PAGE_LIMIT });
      if (reqId !== detailReq.current || selectedRef.current !== phone) return 0;
      if (res && res.ok) {
        const newer = hydrateMessages(res.data.messages);
        added = newer.length;
        const reachedEdge = !res.data.has_more_after;
        // WS messages that arrived while the window was behind the live edge.
        const buffered = reachedEdge ? (pendingWsMessages.current[phone] || []) : [];
        if (reachedEdge) pendingWsMessages.current[phone] = [];
        setContactData(prev => {
          if (!prev || prev.id !== contactId) return prev;
          const ids = new Set(prev.messages.filter(m => m._id != null).map(m => m._id));
          const fresh = newer.filter(m => m._id == null || !ids.has(m._id));
          return {
            ...prev,
            messages: mergePending([...prev.messages, ...fresh], buffered),
            has_more_after: !!res.data.has_more_after,
            quoted: withQuoted(prev.quoted, res.data.quoted),
          };
        });
      }
    } catch (_) { /* transient */ }
    finally {
      loadingMoreRef.current = false;
      setLoadingNewer(false);
    }
    return added;
  }, []);

  // Jump to a message that may lie outside the loaded window (search hit, quote
  // to an old message, "back to latest"): fetch the page around it and replace
  // the window. Resolves true when the message is on screen afterwards.
  const jumpToMessage = useCallback(async (messageId) => {
    const phone = selectedRef.current;
    if (!phone || messageId == null) return false;
    const cur = contactDataRef.current;
    if (cur && (cur.messages || []).some(m => String(m._id) === String(messageId))) {
      setScrollToMsg(messageId);      // already loaded: just focus it
      return true;
    }
    if (!cur) {
      // The conversation itself is still loading (a hit clicked right after
      // opening it): restart that load centered on the message instead of
      // cancelling it without a replacement, which would leave it loading forever.
      setScrollToMsg(messageId);
      loadDetail(phone, { around: messageId });
      return true;
    }
    if (detailAbort.current) detailAbort.current.abort();
    const reqId = ++detailReq.current;
    const contactId = cur.id;
    loadingMoreRef.current = true;
    try {
      const res = await getContactMessages(phone, { around: messageId, limit: PAGE_LIMIT });
      if (reqId !== detailReq.current || selectedRef.current !== phone) return false;
      if (!res || !res.ok) return false;
      setScrollToMsg(messageId);
      setContactData(prev => {
        if (!prev || (contactId != null && prev.id !== contactId)) return prev;
        return {
          ...prev,
          messages: hydrateMessages(res.data.messages),
          has_more_before: !!res.data.has_more_before,
          has_more_after: !!res.data.has_more_after,
          quoted: withQuoted(null, res.data.quoted),
        };
      });
      return true;
    } catch (_) {
      return false;
    } finally {
      loadingMoreRef.current = false;
    }
  }, [loadDetail]);
  jumpToMessageRef.current = jumpToMessage;

  // Back to the live edge after browsing an old part of the conversation.
  const jumpToLatest = useCallback(async () => {
    const phone = selectedRef.current;
    if (!phone) return;
    await loadDetail(phone);
  }, [loadDetail]);

  // Handle chat presence events (typing/recording indicators)
  useEffect(() => {
    if (!chatPresence) return;
    const { phone, state, media } = chatPresence;
    if (!phone) return;

    if (state === 'composing') {
      setTypingState(prev => ({ ...prev, [phone]: media === 'audio' ? 'audio' : 'text' }));
      // WhatsApp emits a single `composing` event (not heartbeated). Auto-clear after
      // 25s as a defensive fallback in case `paused` never arrives (e.g. dropped connection).
      clearTimeout(typingTimers.current[phone]);
      typingTimers.current[phone] = setTimeout(() => {
        setTypingState(prev => { const n = { ...prev }; delete n[phone]; return n; });
      }, 25000);
    } else {
      // paused or unknown → clear
      clearTimeout(typingTimers.current[phone]);
      setTypingState(prev => { const n = { ...prev }; delete n[phone]; return n; });
    }
  }, [chatPresence]);

  // Handle real-time contact info updates (e.g. from save_contact_info tool)
  useEffect(() => {
    if (!contactInfoUpdated) return;
    const { phone, info: updatedInfo } = contactInfoUpdated;
    console.log('[WS] contact_info_updated', phone, updatedInfo);
    if (!phone || !updatedInfo) return;

    // Update sidebar name
    setContacts(prev => prev.map(c =>
      c.phone === phone ? { ...c, name: updatedInfo.name || c.name } : c
    ));

    // Update detail view if this contact is selected
    if (phone === selectedRef.current) {
      setContactData(prev => prev ? { ...prev, info: { ...updatedInfo } } : prev);
    }
  }, [contactInfoUpdated]);

  // Handle global tags registry changes (create/update/delete)
  useEffect(() => {
    if (!tagsChanged) return;
    setGlobalTags(tagsChanged);
  }, [tagsChanged]);

  // Handle real-time AI toggle (e.g. from transfer_to_human tool)
  useEffect(() => {
    if (!contactAiToggled) return;
    const { phone } = contactAiToggled;
    if (!phone) return;
    const fields = {};
    for (const key of ['ai_enabled', 'intent_ai_active', 'intent_ai_name', 'intent_ai_task_id', 'intent_ai_status']) {
      if (Object.prototype.hasOwnProperty.call(contactAiToggled, key)) fields[key] = contactAiToggled[key];
    }
    setContacts(prev => prev.map(c =>
      c.phone === phone ? { ...c, ...fields } : c
    ));
    if (phone === selectedRef.current) {
      setContactData(prev => prev ? { ...prev, ...fields } : prev);
    }
  }, [contactAiToggled]);

  // Handle contact-level tag changes
  useEffect(() => {
    if (!contactTagsUpdated) return;
    const { phone, tags } = contactTagsUpdated;
    if (!phone) return;
    setContacts(prev => prev.map(c =>
      c.phone === phone ? { ...c, tags } : c
    ));
    if (phone === selectedRef.current) {
      setContactData(prev => prev ? { ...prev, tags } : prev);
    }
  }, [contactTagsUpdated]);

  // Handle messages read (WhatsApp mobile ack or AI auto-read)
  useEffect(() => {
    if (!messagesRead) return;
    const { phone, only_user } = messagesRead;
    if (!phone) return;
    setContacts(prev => prev.map(c =>
      c.phone === phone
        ? { ...c, unread_count: 0, ...(only_user ? {} : { unread_ai_count: 0, has_unread_mention: false }) }
        : c
    ));
  }, [messagesRead]);

  // Handle delivery/read status updates for outgoing messages
  useEffect(() => {
    if (!messageStatus) return;
    const { msg_ids, status } = messageStatus;
    if (!msg_ids || !status) return;
    // Always try to update messages by msg_id in the current detail view
    setContactData(prev => {
      if (!prev || !prev.messages) return prev;
      let changed = false;
      const updated = prev.messages.map(m => {
        if (m.msg_id && msg_ids.includes(m.msg_id) && m.status !== status) {
          changed = true;
          return { ...m, status };
        }
        return m;
      });
      return changed ? { ...prev, messages: updated } : prev;
    });
    // Update sidebar last message status (forward-only: sent → delivered → read)
    const { phone } = messageStatus;
    if (phone) {
      const STATUS_ORDER = { sent: 1, delivered: 2, read: 3 };
      setContacts(prev => prev.map(c => {
        if (c.phone === phone && c.last_message_role === 'assistant'
            && (STATUS_ORDER[status] || 0) > (STATUS_ORDER[c.last_message_status] || 0)) {
          return { ...c, last_message_status: status };
        }
        return c;
      }));
    }
  }, [messageStatus]);

  // Handle message deletions/revocations (from this panel, the phone, or the contact)
  useEffect(() => {
    if (!messageAction) return;
    const { action, phone, msg_id, db_id } = messageAction;
    if (phone && phone !== selectedRef.current) return;
    // Both revoke and "delete for me" keep the message in the list (and its content);
    // we only flag it as revoked so it renders with a scope-specific 'deleted'
    // indicator. action 'deleted' => "para mim"; 'revoked' => "para todos".
    const scope = action === 'deleted' ? 'me' : 'all';
    setContactData(prev => {
      if (!prev || !prev.messages) return prev;
      let changed = false;
      const updated = prev.messages.map(m => {
        if (((msg_id && m.msg_id === msg_id) || (db_id && (m._id === db_id || m.id === db_id))) && !m.revoked) {
          changed = true;
          return { ...m, revoked: true, revoke_scope: scope };
        }
        return m;
      });
      return changed ? { ...prev, messages: updated } : prev;
    });
  }, [messageAction]);

  // Handle live avatar updates (background sweep / opening a conversation
  // detected a changed photo) — bump avatar_v so the <img> re-fetches.
  useEffect(() => {
    if (!avatarUpdated) return;
    const { phone, v } = avatarUpdated;
    if (!phone || !v) return;
    setContacts(prev => prev.map(c => c.phone === phone ? { ...c, avatar_v: v } : c));
    setContactData(prev => (prev && prev.phone === phone) ? { ...prev, avatar_v: v } : prev);
  }, [avatarUpdated]);

  // Handle reaction updates (from this panel, the phone, or the contact)
  useEffect(() => {
    if (!messageReaction) return;
    const { phone, msg_id, reactions } = messageReaction;
    if (phone && phone !== selectedRef.current) return;
    setContactData(prev => {
      if (!prev || !prev.messages) return prev;
      let changed = false;
      const updated = prev.messages.map(m => {
        if (msg_id && m.msg_id === msg_id) {
          changed = true;
          return { ...m, reactions: (reactions && Object.keys(reactions).length) ? reactions : undefined };
        }
        return m;
      });
      return changed ? { ...prev, messages: updated } : prev;
    });
  }, [messageReaction]);

  // A received file was dropped by the download policy, deleted from the file
  // manager, or fetched again by the "Baixar" button: swap the bubble in place.
  useEffect(() => {
    if (!mediaUpdated) return;
    const { phone, msg_id, media_state, media_path } = mediaUpdated;
    if (!msg_id || (phone && phone !== selectedRef.current)) return;
    setContactData(prev => {
      if (!prev || !prev.messages) return prev;
      let changed = false;
      const updated = prev.messages.map(m => {
        if (m.msg_id !== msg_id) return m;
        changed = true;
        const next = { ...m, media_state: media_state || undefined, media_path: media_path || undefined };
        if (!media_path) delete next.media_path;
        if (!media_state) delete next.media_state;
        return next;
      });
      return changed ? { ...prev, messages: updated } : prev;
    });
  }, [mediaUpdated]);

  // Sync last assistant message status from chat detail → sidebar
  // Covers both WS updates and fresh data from API fetch
  useEffect(() => {
    if (!contactData || !contactData.messages || !selected) return;
    // An old window says nothing about the conversation's latest message.
    if (contactData.has_more_after) return;
    const msgs = contactData.messages;
    // Find the last visible (non-transcription/system) assistant message
    for (let i = msgs.length - 1; i >= 0; i--) {
      const m = msgs[i];
      if (m.role === 'assistant' && m.status) {
        setContacts(prev => prev.map(c => {
          if (c.phone === selected && c.last_message_role === 'assistant' && m.status !== c.last_message_status) {
            return { ...c, last_message_status: m.status };
          }
          return c;
        }));
        break;
      }
    }
  }, [contactData, selected]);

  // Handle real-time messages from WebSocket
  useEffect(() => {
    if (!newMessage) return;
    const { phone, message } = newMessage;

    // Update detail view if this contact is selected
    // Use selectedRef to avoid stale closure
    if (phone === selectedRef.current) {
      // Use functional updater — prev is always the latest contactData
      setContactData(prev => {
        if (!prev) {
          // Contact data still loading — buffer in per-phone map
          const buf = pendingWsMessages.current[phone] || [];
          if (!buf.some(m => sameMessage(m, message))) {
            pendingWsMessages.current[phone] = [...buf, message];
          }
          return prev;
        }
        // Browsing an old part of the conversation: this message belongs to the
        // part not loaded yet. Buffer it; it is merged on reaching the latest.
        if (prev.has_more_after) {
          const buf = pendingWsMessages.current[phone] || [];
          if (!buf.some(m => sameMessage(m, message))) {
            pendingWsMessages.current[phone] = [...buf, message];
          }
          return prev;
        }
        // Reconcile by GOWA msg_id first: a plugin may have rewritten the text
        // (e.g. appended a signature), so an optimistic/prior copy with the same
        // msg_id won't match by content — adopt the server's text in place
        // instead of appending a duplicate.
        if (message.msg_id && prev.messages) {
          const byId = prev.messages.findIndex(m => m.msg_id === message.msg_id);
          if (byId !== -1) {
            const updated = [...prev.messages];
            updated[byId] = {
              ...updated[byId],
              content: message.content != null ? message.content : updated[byId].content,
              status: message.status || updated[byId].status,
              _status: null,
            };
            return { ...prev, messages: updated };
          }
        }
        // Deduplicate: msg_id/_id decide when both sides have one; otherwise ts + role,
        // or content + role within 30s (optimistic bubbles have no msg_id yet).
        const dupIdx = findDuplicateIndex(message, prev.messages);
        if (dupIdx !== -1) {
          // Merge ids/status from server into existing (optimistic) message
          if (message.msg_id || message.status || message._id) {
            const updated = [...prev.messages];
            updated[dupIdx] = { ...updated[dupIdx],
              ...(message.msg_id ? { msg_id: message.msg_id } : {}),
              ...(message._id && !updated[dupIdx]._id ? { _id: message._id } : {}),
              ...(message.status && !updated[dupIdx]._status ? { status: message.status } : {}),
            };
            return { ...prev, messages: updated };
          }
          return prev;
        }
        return {
          ...prev,
          messages: [...(prev.messages || []), message],
          updated_at: message.ts,
        };
      });
      if (message.role === 'user' && pageVisibleRef.current) markAsRead(phone);
    } else {
      // Contact NOT selected — buffer for when it's opened
      const buf = pendingWsMessages.current[phone] || [];
      if (!buf.some(m => sameMessage(m, message))) {
        pendingWsMessages.current[phone] = [...buf, message];
      }
    }

    // Skip contact list preview update for transcription, system_notice, tool_call, and error messages
    if (message.role === 'transcription' || message.role === 'system_notice' || message.role === 'tool_call' || message.role === 'error') return;

    setContacts(prev => {
      const idx = prev.findIndex(c => c.phone === phone);
      if (idx >= 0) {
        const updated = [...prev];
        const isUserMsg = message.role === 'user';
        const isViewing = phone === selectedRef.current && pageVisibleRef.current;
        let lastPreview = (message.content || '').substring(0, 80);
        if (message.media_type === 'image') lastPreview = message.content || '📷 Imagem';
        else if (message.media_type === 'audio') lastPreview = '🎤 Áudio';
        else if (message.media_type === 'video') lastPreview = message.content || '🎥 Vídeo';
        else if (message.media_type === 'sticker') lastPreview = '🎨 Sticker';
        else if (message.media_type === 'document') lastPreview = message.content || '📄 Documento';
        else if (message.media_type === 'location') lastPreview = message.content || '📍 Localização';
        else if (message.media_type === 'live_location') lastPreview = '📍 Localização ao vivo';
        else if (message.media_type === 'poll') lastPreview = message.content || '📊 Enquete';
        else if (message.media_type === 'interactive') lastPreview = message.content || '↩️ Resposta';
        else if (message.media_type === 'order') lastPreview = message.content || '🛒 Pedido';
        else if (message.media_type === 'product') lastPreview = '🏷️ Produto';
        else if (message.media_type === 'contact' || message.media_type === 'contacts') lastPreview = message.content || '👤 Contato';
        updated[idx] = {
          ...updated[idx],
          last_message: lastPreview,
          last_message_role: message.role,
          last_message_ts: message.ts,
          last_message_status: message.status || '',
          last_message_msg_id: message.msg_id || '',
          msg_count: updated[idx].msg_count + 1,
          unread_count: isUserMsg && !isViewing
            ? (updated[idx].unread_count || 0) + 1
            : updated[idx].unread_count || 0,
          unread_ai_count: message.role === 'assistant' && !isViewing
            ? (updated[idx].unread_ai_count || 0) + 1
            : updated[idx].unread_ai_count || 0,
          has_unread_mention: (message.mentioned && !isViewing)
            ? true
            : (updated[idx].has_unread_mention || false),
          updated_at: message.ts,
        };
        return sortContacts(updated);
      }
      fetchContacts(search);
      return prev;
    });
  }, [newMessage]);

  const messages = contactData ? contactData.messages || [] : [];
  const info = contactData ? contactData.info || {} : {};

  const autoReply = config ? config.auto_reply : false;
  // Screen privacy (hide names/numbers while recording). Display only.
  const privacy = useMemo(() => privacyFromConfig(config),
    [config && config.privacy_name_display, config && config.privacy_phone_display]);
  const handleToggleAutoReply = useCallback(async (newValue) => {
    if (onConfigSave) {
      await onConfigSave({ auto_reply: newValue });
    }
  }, [onConfigSave]);

  return html`
    <div class="flex flex-col lg:flex-row h-full">
      <!-- Sidebar -->
      <div class="shrink-0 border-r border-wa-border transition-all duration-300 overflow-hidden ${sidebarHidden ? 'lg:w-0 lg:border-r-0' : 'lg:w-[400px]'} ${selected && !searchPanelVisible ? 'hidden lg:flex lg:flex-col' : 'flex flex-col w-full'}">
        <${ContactList}
          contacts=${filterUnreadContacts(contacts, unreadOnly, keptUnread)}
          unreadOnly=${unreadOnly}
          onToggleUnread=${() => setUnreadOnly(value => !value)}
          loading=${loading}
          search=${searchScopeActive ? conversationSearch.query : search}
          onSearchChange=${searchScopeActive ? conversationSearch.changeQuery : handleSearchChange}
          conversationSearch=${searchScopeActive ? conversationSearch : null}
          searchContact=${searchScopeActive ? contactData : null}
          onSearchResult=${messageId => {
            conversationSearch.hide();
            requestAnimationFrame(() => jumpToMessage(messageId));
          }}
          onSearchBack=${conversationSearch.hide}
          privacy=${privacy}
          selected=${selected}
          onSelect=${selectContact}
          onContextMenu=${setCtxMenu}
          typingState=${typingState}
          showArchived=${showArchived}
          onToggleArchived=${handleToggleArchived}
          globalTags=${globalTags}
          onStartConversation=${handleStartConversation}
          checkingPhone=${checkingPhone}
          checkPhoneError=${checkPhoneError}
          wsConnected=${wsConnected}
          autoReply=${autoReply}
          onToggleAutoReply=${handleToggleAutoReply}
          selectionMode=${selectionMode}
          selectedPhones=${selectedPhones}
          onEnterSelection=${enterSelection}
          onExitSelection=${exitSelection}
          onToggleSelect=${toggleSelect}
          onSelectAll=${selectAllContacts}
          onCreateTag=${handleCreateTag}
          onClearSelection=${clearSelection}
          onBulkAI=${handleBulkAI}
          onBulkArchive=${handleBulkArchive}
          onBulkTag=${handleBulkTag}
          onBulkRemoveAllTags=${handleBulkRemoveAllTags}
          onBulkPin=${handleBulkPin}
          onBulkMarkRead=${handleBulkMarkRead}
          onBulkMarkUnread=${handleBulkMarkUnread}
        />
      </div>
      <!-- Toggle sidebar button (desktop only) -->
      <button
        class="hidden lg:flex items-center justify-center w-[14px] shrink-0 bg-wa-panel hover:bg-wa-hover border-r border-wa-border cursor-pointer transition-colors"
        onClick=${() => setSidebarHidden(h => !h)}
        title=${sidebarHidden ? 'Mostrar contatos' : 'Esconder contatos'}
      >
        <span class="text-wa-secondary text-[11px] select-none">${sidebarHidden ? '›' : '‹'}</span>
      </button>
      <!-- Chat panel -->
      <div class="flex-1 min-w-0 min-h-0 ${!selected || searchPanelVisible ? 'hidden lg:flex' : 'flex'} relative">
        <div class="w-full h-full flex flex-col">
          ${loadingDetail
            ? html`<div class="flex items-center justify-center h-full bg-wa-panel text-wa-secondary animate-pulse-slow text-[14px]">Carregando...</div>`
            : html`<${ContactDetail}
                phone=${selected}
                privacy=${privacy}
                onBack=${() => selectContact(null)}
                messages=${messages}
                setContactData=${setContactData}
                info=${info}
                contact=${contactData}
                onAvatarClick=${() => selected && setShowInfoPanel(true)}
                contactTyping=${selected && typingState[selected] || null}
                globalTags=${globalTags}
                groupParticipantsChanged=${groupParticipantsChanged}
                scrollToMsg=${scrollToMsg}
                onScrolledToMsg=${() => setScrollToMsg(null)}
                onOpenParticipant=${handleOpenParticipant}
                loadingOlder=${loadingOlder}
                loadingNewer=${loadingNewer}
                onLoadOlder=${loadOlder}
                onLoadNewer=${loadNewer}
                onSearchConversation=${() => {
                  setSidebarHidden(false);
                  setSelectionMode(false);
                  setSelectedPhones([]);
                  setShowInfoPanel(false);
                  conversationSearch.open();
                }}
                onJumpToMessage=${jumpToMessage}
                onJumpToLatest=${jumpToLatest}
              />`
          }
          ${showInfoPanel && selected ? html`
            <${ContactInfoPanel}
              phone=${selected}
              info=${info}
              contactTags=${contactData && contactData.tags || []}
              globalTags=${globalTags}
              onGlobalTagsChange=${setGlobalTags}
              isGroup=${contactData && contactData.is_group}
              groupName=${contactData && contactData.group_name}
              avatarV=${contactData && contactData.avatar_v}
              privacy=${privacy}
              onClose=${() => setShowInfoPanel(false)}
              onSave=${(updatedInfo, updatedTags) => {
                setContactData(prev => prev ? { ...prev, info: updatedInfo, tags: updatedTags } : prev);
                setContacts(prev => prev.map(c =>
                  c.phone === selected ? { ...c, name: updatedInfo.name || c.name, tags: updatedTags } : c
                ));
                setShowInfoPanel(false);
              }}
            />
          ` : null}
        </div>
      </div>
      ${ctxMenu ? html`
        <${ContextMenu}
          x=${ctxMenu.x}
          y=${ctxMenu.y}
          phone=${ctxMenu.phone}
          aiEnabled=${ctxMenu.aiEnabled}
          contactTags=${ctxMenu.tags}
          globalTags=${globalTags}
          isArchived=${ctxMenu.isArchived}
          isUnread=${ctxMenu.isUnread}
          isPinned=${ctxMenu.isPinned}
          onToggleAI=${handleToggleAI}
          onEditContact=${(phone) => {
            if (selectedRef.current === phone) {
              // Already open — the [selected] effect won't refire, so open directly.
              setShowInfoPanel(true);
            } else {
              openInfoAfterSelect.current = true;
              selectContact(phone);
            }
          }}
          onMarkUnread=${handleMarkUnread}
          onMarkRead=${handleMarkRead}
          onTagsUpdate=${(phone, newTags) => {
            setContacts(prev => prev.map(c => c.phone === phone ? { ...c, tags: newTags } : c));
            setCtxMenu(prev => prev && prev.phone === phone ? { ...prev, tags: newTags } : prev);
            if (phone === selectedRef.current) {
              setContactData(prev => prev ? { ...prev, tags: newTags } : prev);
            }
          }}
          onArchive=${handleArchive}
          onPin=${handlePin}
          onDelete=${handleDelete}
          onCreateTag=${handleCreateTag}
          onClose=${() => setCtxMenu(null)}
        />
      ` : null}
      ${startChatPhone ? html`
        <${StartChatWarningModal}
          phone=${startChatPhone}
          phoneDisplay=${privacy.phone === 'full' ? formatPhoneDisplay(startChatPhone) : (maskPhone(startChatPhone, privacy.phone) || 'este número')}
          onConfirm=${() => confirmStartConversation(startChatPhone)}
          onClose=${() => setStartChatPhone(null)}
        />
      ` : null}
    </div>
  `;
}
