import { useState, useEffect, useRef } from 'preact/hooks';
import { searchConversationMessages } from '../../services/api.js';

const emptyPage = () => ({ results: [], has_more: false, next_before: null });

// State only: the existing sidebar owns the single search input and its results.
export function useConversationSearch(selected) {
  const [phone, setPhone] = useState(null);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(emptyPage);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [visible, setVisible] = useState(false);
  const [focusNonce, setFocusNonce] = useState(0);
  const pending = useRef({ generation: 0, timer: null, controller: null });
  const identity = useRef(null);

  function cancel() {
    pending.current.generation++;
    clearTimeout(pending.current.timer);
    pending.current.controller?.abort();
  }

  // Invalidate synchronously on contact switch, before effect cleanup runs.
  if (identity.current !== selected) {
    identity.current = selected;
    cancel();
  }
  useEffect(() => { exit(); }, [selected]);
  useEffect(() => () => cancel(), []);

  function exit(keepVisible = false) {
    cancel();
    setPhone(null);
    setQuery('');
    setPage(emptyPage());
    setError('');
    setLoading(false);
    setVisible(keepVisible);
  }

  function open() {
    if (!selected) return;
    if (phone !== selected) {
      exit();
      setPhone(selected);
    }
    setVisible(true);
    setFocusNonce(value => value + 1);
  }

  async function load(text, before = null) {
    cancel();
    const generation = pending.current.generation;
    const controller = new AbortController();
    pending.current.controller = controller;
    setLoading(true);
    setError('');
    try {
      const response = await searchConversationMessages(phone, text.trim(), before, controller.signal);
      if (generation !== pending.current.generation) return;
      if (!response.ok) throw new Error('search failed');
      setPage(previous => ({ ...response.data,
        results: before == null ? response.data.results : [...previous.results, ...response.data.results] }));
    } catch (err) {
      if (generation === pending.current.generation && err.name !== 'AbortError') {
        setError('Não foi possível pesquisar. Tente de novo.');
      }
    } finally {
      if (generation === pending.current.generation) setLoading(false);
    }
  }

  function changeQuery(text) {
    cancel();
    setQuery(text);
    setPage(emptyPage());
    setError('');
    setLoading(Boolean(text.trim()));
    if (text.trim()) pending.current.timer = setTimeout(() => load(text), 300);
  }

  return { phone, query, page, loading, error, visible, focusNonce,
    open, exit: () => exit(true), changeQuery, hide: () => setVisible(false),
    loadMore: () => load(query, page.next_before) };
}
