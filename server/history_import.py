"""Explicit, bounded WhatsApp backfill. Never replay historical records as webhooks."""
from __future__ import annotations

import asyncio
import errno
import json
import logging
import re
import time
import uuid
from collections.abc import AsyncIterator
from datetime import datetime, timezone

from config.settings import TECHIFY_PROVISION_NUMBER
from db.repositories import config_repo, history_repo as repo
from db.repositories.contact_repo import _br_phone_variants
from gowa import binary
from gowa.client import GOWASendError
from server.file_manager import clean_name
from gowa.sandbox import SANDBOX_CONTACT_PREFIX

logger = logging.getLogger(__name__)
PAGE = 100
WAIT_INITIAL = 60
WAIT_OLDER = 30
RUN_SECONDS = 2 * 60 * 60
MEDIA = {'audio': 'include_audio', 'image': 'include_images', 'document': 'include_documents'}
CHAT = re.compile(r'(?:[0-9]{5,20}@s\.whatsapp\.net|[0-9]{5,25}(?:-[0-9]+)?@g\.us)')
MSG_ID = re.compile(r'[A-Za-z0-9_:-]{1,256}')


class Interrupted(Exception):
    pass


class StorageFull(Exception):
    pass


class Cancelled(Exception):
    pass


def timestamp(value: object) -> float:
    if isinstance(value, str) and not value.isdigit():
        dt = datetime.fromisoformat(value)
        if dt.tzinfo is None:
            raise ValueError('Missing timezone')
        return dt.timestamp()
    result = float(value or 0)
    return result / 1000 if result > 10**12 else result


def iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, timezone.utc).isoformat(timespec='seconds')


def parse_message(raw: dict, jid: str) -> dict | None:
    """Copy only displayable fields, never GOWA URLs, keys or raw metadata."""
    if raw.get('chat_jid', jid) != jid:
        raise ValueError('Wrong chat')
    if any(raw.get(k) for k in ('revoked', 'is_revoked', 'deleted', 'view_once', 'is_view_once', 'expired')):
        return None
    if raw.get('expires_at') and timestamp(raw['expires_at']) <= time.time():
        return None
    kind = raw.get('media_type') or None
    if kind in ('call', 'protocol', 'reaction', 'notification'):
        return None
    mid = raw.get('id') or raw.get('msg_id')
    mine = raw.get('is_from_me', raw.get('from_me'))
    if not isinstance(mid, str) or not MSG_ID.fullmatch(mid) or not isinstance(mine, bool):
        raise ValueError('Invalid source')
    ts = timestamp(raw.get('timestamp') or raw.get('ts'))
    if not 0 < ts < 253402300799:
        raise ValueError('Invalid timestamp')
    kind = {'ptt': 'audio', 'video_note': 'video'}.get(kind, kind)
    body = str(raw.get('content') or raw.get('body') or raw.get('caption') or '').strip()
    name = None
    if kind == 'document':
        name = clean_name(raw.get('filename') or raw.get('file_name')) or None
        label = 'enviado' if mine else 'recebido'
        body = f"[Documento {label}: {name or 'documento'}]" + ('\n' + body if body else '')
    if kind not in (*MEDIA, 'video', 'sticker'):
        kind = None
    if not kind and not body:
        return None
    if jid.endswith('@g.us') and not mine:
        sender = raw.get('sender_display_name') or str(raw.get('sender_jid') or '').split('@')[0]
        sender = str(sender or 'Participante').replace(']', '').replace('\n', ' ')[:150]
        body = f'[{sender}]: {body}'
    context = raw.get('context_metadata') or {}
    if isinstance(context, str):
        try:
            context = json.loads(context)
        except ValueError:
            context = {}
    reply = context.get('replied_to_id') if isinstance(context, dict) else None
    size = raw.get('file_length')
    return dict(history_jid=jid, msg_id=mid, ts=ts, content=body,
                role='assistant' if mine else 'user', status='operator' if mine else None,
                reply_to_msg_id=reply if isinstance(reply, str) and MSG_ID.fullmatch(reply) else None,
                media_type=kind, media_state='discarded' if kind else None, media_name=name,
                history_size=size if isinstance(size, int) and 0 < size < 2**63 else None)


def excluded_numbers(settings) -> set[str]:
    numbers = [TECHIFY_PROVISION_NUMBER, *settings.get('provisioning_phones', [])]
    numbers += [key[len(SANDBOX_CONTACT_PREFIX):] for key in config_repo.keys_with_prefix(SANDBOX_CONTACT_PREFIX)]
    return {variant for number in numbers for variant in _br_phone_variants(number)}


class HistoryRun:
    def __init__(self, deps, account: str, start: float, kinds: list[str], version: str):
        self.deps = deps
        self.gowa = deps.gowa_client
        self.device = self.gowa.device_id
        self.account = account
        self.start, self.end = start, time.time()
        self.kinds = kinds
        self.version = version
        self.supported = binary.version_cmp(version, '9.4.0') >= 0
        self.counts = dict.fromkeys(('chats', 'no_anchor', 'limited', 'inserted', 'existing', 'conflicts',
                                    'audio', 'image', 'document', 'audio_failed', 'image_failed',
                                    'document_failed', 'oversize', 'errors', 'bytes'), 0)
        self.data = dict(run_id=uuid.uuid4().hex, phase='waiting', status='running', counts=self.counts, message='')
        self.stop = asyncio.Event()
        self.deadline = time.monotonic() + RUN_SECONDS
        self.saved = 0.0
        self.oldest = {}
        self.limited = set()
        self.excluded = set()
        self.ambiguous_chats = set()

    async def check(self) -> None:
        if self.deps.state.stop_event.is_set():
            raise Interrupted('O sistema foi reiniciado. Você pode repetir a importação.')
        if self.stop.is_set() or not await asyncio.to_thread(repo.active, self.data['run_id']):
            raise Cancelled
        if time.monotonic() > self.deadline:
            raise Interrupted('Tempo de importação esgotado. Repita para continuar.')
        if await asyncio.to_thread(self.gowa.history_account) != self.account or self.device != self.gowa.device_id:
            raise Interrupted('A conexão ou conta do WhatsApp mudou. Confira a conta e tente de novo.')
        if time.monotonic() - self.saved >= 1:
            await self.save()

    async def save(self) -> None:
        if not await asyncio.to_thread(repo.checkpoint, self.data):
            raise Cancelled
        self.saved = time.monotonic()

    async def pause(self, delay: float) -> None:
        try:
            await asyncio.wait_for(self.stop.wait(), delay)
        except TimeoutError:
            pass
        await self.check()

    async def pages(self, jid: str = '', start: float | None = None,
                    end: float | None = None) -> AsyncIterator[list[dict]]:
        # Older GOWA stores local offsets as text, so widen SQL bounds, then filter in epoch.
        pad = 86400 if binary.version_cmp(self.version, '9.12.0') < 0 else 0
        offset, signatures = 0, set()
        while True:
            await self.check()
            rows = await asyncio.to_thread(self.gowa.history_page, offset, jid=jid,
                                          start=iso(max(0, start-pad)) if start is not None else '',
                                          end=iso(end+pad+1) if end is not None else '', limit=PAGE)
            if not rows:
                return
            signature = hash(tuple(str(m.get('id') or m.get('msg_id') or m.get('jid')) for m in rows))
            if signature in signatures:
                raise GOWASendError('Página repetida.')
            signatures.add(signature)
            yield rows
            if len(rows) < PAGE:
                return
            offset += len(rows)

    async def chats(self) -> dict[str, dict]:
        result = {}
        async for page in self.pages():
            for chat in page:
                jid = str(chat.get('jid') or chat.get('chat_jid') or '')
                if CHAT.fullmatch(jid):
                    phone = jid if jid.endswith('@g.us') else jid.split('@')[0]
                    if phone not in self.excluded:
                        result[jid] = dict(chat, phone=phone)
                elif jid.endswith('@lid') or not jid:
                    self.limit(jid)
        return result

    def limit(self, jid: str) -> None:
        self.limited.add(jid)
        self.counts['limited'] = len(self.limited)

    async def cutoff(self, jid: str, first: dict | None) -> float:
        """A legacy combined balloon stores only the last ID. Prove its whole boundary."""
        if not first or first['ts'] >= self.end:
            return self.end
        if first['ts'] <= self.start:
            return self.start
        found = False
        remaining = first['content'].strip()
        async for page in self.pages(jid, self.start, self.end):
            for raw in page:
                if not found and (raw.get('id') or raw.get('msg_id')) != first['msg_id']:
                    continue
                entry = parse_message(raw, jid)
                if not entry:
                    continue
                if first['media_type'] or first['role'] == 'assistant':
                    return entry['ts']
                if first['revoked'] or entry['role'] != 'user' or entry['media_type']:
                    return self.ambiguous(jid)
                found = True
                text = entry['content'].strip()
                if text == remaining:
                    return entry['ts']
                if not text or not remaining.endswith('\n' + text):
                    return self.ambiguous(jid)
                remaining = remaining[:-len(text)-1].rstrip()
        return self.ambiguous(jid)

    def ambiguous(self, jid: str) -> float:
        if jid not in self.ambiguous_chats:
            self.counts['conflicts'] += 1
            self.ambiguous_chats.add(jid)
        return self.start

    async def read_chat(self, jid: str, chat: dict, *, until: float | None = None,
                        recount: bool = False) -> None:
        phone = chat['phone']
        first = await asyncio.to_thread(repo.boundary, phone)
        end = await self.cutoff(jid, first)
        if end <= self.start:
            return
        if until is not None:
            end = min(end, until)
        group = jid.endswith('@g.us')
        name = str(chat.get('name') or '').strip()[:200]
        now = time.time()
        contact = dict(phone=phone, is_group=int(group), group_name=name if group else '',
                       name='~' + name.lstrip('~') if name and not group else '', is_archived=int(chat.get('archived') is True),
                       ai_enabled=int(self.default_ai), ai_disabled_at=None if self.default_ai else now,
                       created_at=now, updated_at=now)
        seen = set()
        async for raw_page in self.pages(jid, self.start, end):
            page = []
            for raw in raw_page:
                try:
                    entry = parse_message(raw, jid)
                except (ValueError, TypeError, OverflowError):
                    self.counts['errors'] += 1
                    continue
                if not entry or entry['msg_id'] in seen:
                    continue
                ts = entry['ts']
                self.oldest[jid] = min(self.oldest.get(jid, ts), ts)
                if not self.start <= ts < end:
                    continue
                seen.add(entry['msg_id'])
                page.append(entry)
            if not page:
                continue
            await self.check()
            # Pending/processing events belong to the live path, including its grouped texts.
            pending = {m.get('msg_id') for number in _br_phone_variants(phone)
                       for m in self.deps.state.pending_messages.get(number, [])}
            page = [m for m in page if m['msg_id'] not in pending
                    and m['msg_id'] not in self.deps.state.processed_messages]
            if not page:
                continue
            page.sort(key=lambda m: (m['ts'], m['msg_id']))
            inserted, known, conflicts = await asyncio.to_thread(
                repo.store_page, self.data['run_id'], self.account, contact, first and first['id'], page)
            self.counts['inserted'] += inserted
            if not recount:
                self.counts['existing'] += known
            self.counts['conflicts'] += conflicts
            if conflicts:
                return

    async def probe(self, jid: str, before: float, anchor: str = '') -> bool:
        # Probe without a lower bound: a cold chat may predate the selected day.
        async for page in self.pages(jid, end=before):
            for raw in page:
                if raw.get('media_type') == 'call':
                    continue
                ts = timestamp(raw.get('timestamp') or raw.get('ts'))
                if ts > 0 and (ts < before or (ts == before and not anchor)):
                    return True
        return False

    async def older(self, jid: str, chat: dict) -> None:
        first = await asyncio.to_thread(repo.boundary, chat['phone'])
        if first and first['ts'] <= self.start:
            return
        if self.oldest.get(jid, self.end) <= self.start or await self.probe(jid, self.start):
            return
        if jid not in self.oldest:
            rows = await asyncio.to_thread(self.gowa.history_page, 0, jid=jid, limit=1)
            if not rows:
                self.counts['no_anchor'] += 1
                return
        previous = None
        while self.supported and time.monotonic() < self.remote_deadline:
            await self.pause(0.5)
            request = await asyncio.to_thread(self.gowa.request_history, jid)
            anchor = request.get('anchor_message_id')
            ts = timestamp(request.get('anchor_timestamp'))
            if not anchor or ts <= 0 or previous == anchor:
                break
            if ts <= self.start:
                await self.read_chat(jid, chat, recount=True)
                return
            previous = anchor
            deadline = min(self.remote_deadline, time.monotonic() + WAIT_OLDER)
            delay = 1
            while time.monotonic() < deadline:
                await self.pause(delay)
                if await self.probe(jid, ts, anchor):
                    await self.read_chat(jid, chat, until=ts+1, recount=True)
                    if self.oldest.get(jid, self.end) <= self.start or await self.probe(jid, self.start):
                        return
                    break
                delay = min(5, delay*2)
            else:
                break
        self.limit(jid)

    async def media(self) -> None:
        from server.history_media import recover
        after = 0
        while self.kinds:
            rows = await asyncio.to_thread(repo.candidates, self.account, self.start, self.end, self.kinds, after)
            if not rows:
                break
            for row in rows:
                after = row['id']
                if row['phone'] in self.excluded:
                    continue
                await self.check()
                kind = row['media_type']
                size = row['history_size'] or 0
                if size > 500_000_000 and binary.parse_version(self.version) == (9, 6, 0):
                    self.counts['oversize'] += 1
                    continue
                try:
                    saved = await recover(self.deps, row, self.check)
                    if saved:
                        self.counts[kind] += 1
                        self.counts['bytes'] += saved
                except (GOWASendError, OSError, ValueError) as exc:
                    if getattr(exc, 'reason', '') == 'storage_full':
                        raise StorageFull from exc
                    if isinstance(exc, OSError) and exc.errno == errno.ENOSPC:
                        raise Interrupted('Espaço insuficiente para os arquivos.') from exc
                    if getattr(exc, 'error_type', '') == 'oversize' or getattr(exc, 'reason', '') == 'too_large':
                        self.counts['oversize'] += 1
                    else:
                        self.counts[kind + '_failed'] += 1

    async def run(self) -> None:
        status, message = 'completed', 'Importação finalizada. O WhatsApp pode não ter fornecido todo o período.'
        try:
            self.default_ai = await asyncio.to_thread(self.deps.settings.get, 'default_ai_enabled', True)
            self.excluded = await asyncio.to_thread(excluded_numbers, self.deps.settings)
            until = time.monotonic() + WAIT_INITIAL
            chats = await self.chats()
            while not chats and time.monotonic() < until:
                await self.pause(2)
                chats = await self.chats()
            self.data['phase'] = 'reading'
            await self.save()
            # Reconcile late bootstrap batches and shifts in the paginated chat list.
            for attempt in range(2):
                if attempt:
                    await self.pause(2)
                    chats.update(await self.chats())
                for jid, chat in chats.items():
                    try:
                        await self.read_chat(jid, chat, recount=bool(attempt))
                    except (GOWASendError, ValueError, TypeError):
                        self.counts['errors'] += 1
                        self.limit(jid)
                    if not attempt:
                        self.counts['chats'] += 1
            self.counts['chats'] = len(chats)
            self.data['phase'] = 'older'
            await self.save()
            # Reserve time for chosen files even when many phones never answer.
            self.remote_deadline = min(self.deadline - 1800, time.monotonic() + 900)
            for jid, chat in chats.items():
                if jid in self.ambiguous_chats:
                    continue
                if time.monotonic() >= self.remote_deadline:
                    self.limit(jid)
                    continue
                try:
                    await self.older(jid, chat)
                except GOWASendError as exc:
                    if exc.error_type == 'no_anchor':
                        self.counts['no_anchor'] += 1
                    else:
                        if exc.error_type in ('unsupported', 'reachout_timelock'):
                            self.supported = False
                        self.counts['errors'] += 1
                        self.limit(jid)
                except (ValueError, TypeError):
                    self.counts['errors'] += 1
                    self.limit(jid)
            self.data['phase'] = 'media'
            await self.save()
            if self.kinds:
                await self.media()
            await self.check()
            if not chats:
                status, message = 'partial', 'Nenhuma conversa disponível no WhatsApp. Tente novamente após a sincronização.'
            elif any(self.counts[k] for k in ('errors', 'limited', 'conflicts', 'no_anchor', 'oversize',
                                               'audio_failed', 'image_failed', 'document_failed')):
                status, message = 'partial', 'Nem todo o histórico ou os arquivos puderam ser confirmados. Você pode tentar novamente.'
                if not self.supported:
                    message += ' Não foi possível pedir mensagens anteriores ao celular.'
        except StorageFull:
            status, message = 'partial', 'Limite de armazenamento atingido. As mensagens foram mantidas. Libere espaço em Arquivos e repita para buscar os anexos.'
        except Cancelled:
            status, message = 'cancelled', 'Importação cancelada. O que já foi importado foi mantido.'
        except Interrupted as exc:
            status, message = 'interrupted', str(exc)
        except asyncio.CancelledError:
            status, message = 'interrupted', 'Importação interrompida pelo servidor.'
            raise
        except Exception as exc:
            logger.error('History import stopped (%s)', type(exc).__name__)
            status, message = 'failed', 'Falha ao importar. Confira a conexão e tente de novo.'
        finally:
            self.data.update(phase='done', status=status, message=message)
            if not await asyncio.to_thread(repo.checkpoint, self.data):
                self.data.update(status='cancelled', message='Importação cancelada.')
                await asyncio.to_thread(repo.checkpoint, self.data)
            files = sum(self.counts[k] for k in MEDIA)
            if files:
                await asyncio.to_thread(self.deps.file_manager.invalidate)
                await self.deps.ws_manager.broadcast('storage_changed', dict(files=files, bytes=self.counts['bytes'], messages=files))
            if files or self.counts['inserted']:
                await self.deps.ws_manager.broadcast('history_import_done', {})
