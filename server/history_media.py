"""Files of imported WhatsApp history: recover them on request, keep documents private.

The history importer inserts media messages without a file (``media_state =
'discarded'``) and, only for the categories the person ticked, calls
:func:`recover` once per message. The **Baixar** button uses the same
:func:`fetch_into_place` under the same :func:`download_lock`, so the two never
race over GOWA's download folders.

Imported documents are untrusted bytes in any format. They are stored under
``<root>/private/`` with a random name, and a neutral extension unless the
content proves its type. ``/statics`` refuses that folder
(:class:`ProtectedStaticFiles`), so they only leave through ``/api/files``, which
needs the panel login and sends ``nosniff``.

Logs carry no names, numbers, ids or paths.
"""

from __future__ import annotations

import asyncio
import errno
import logging
import os
import re
import shutil
import time
import uuid
from pathlib import Path
from typing import Awaitable, Callable

from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException

from db.repositories import history_media_repo, message_repo
from server import file_manager, media_policy

logger = logging.getLogger(__name__)

#: Media types the history import may fetch (videos and stickers stay out).
HISTORY_KINDS = ("audio", "image", "document")
#: Room kept free on the disk: a full disk would break the database too.
MIN_FREE_BYTES = 200 * 1024 ** 2
# WhatsApp ids are short alnum strings. It is also a URL segment for GOWA: no
# "/" and no leading dot ("..").
_MSG_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$")
_USER_SUFFIX = "@s.whatsapp.net"


class RecoverError(ValueError):
    """A file that cannot be recovered; ``reason`` says why (no personal data).

    ``invalid_reference`` (bad message id), ``unsupported_chat`` (e.g. ``@lid``),
    ``too_large``, ``invalid_content`` (bytes are not the announced type),
    ``outside_root`` (GOWA answered with a path outside ``statics/media``).
    """

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


class ProtectedStaticFiles(StaticFiles):
    """``/statics`` without the ``private`` folder of the two media roots."""

    def __init__(self, *, directory, **kwargs):
        super().__init__(directory=directory, **kwargs)
        self._private = tuple(
            os.path.normcase(os.path.realpath(os.path.join(directory, name, file_manager.PROTECTED_DIR)))
            for name in file_manager.ROOTS.values()
        )

    async def get_response(self, path: str, scope):
        # realpath + normcase: symlinks, "..", and on Windows letter case and
        # short names all collapse to the real folder before comparing.
        real = os.path.normcase(os.path.realpath(os.path.join(str(self.directory), path)))
        if any(real == p or real.startswith(p + os.sep) for p in self._private):
            raise HTTPException(status_code=404)
        return await super().get_response(path, scope)


def download_lock(deps) -> asyncio.Lock:
    """The one lock per app that serialises every on-demand media download."""
    lock = getattr(deps, "media_download_lock", None)
    if lock is None:
        lock = deps.media_download_lock = asyncio.Lock()
    return lock


def chat_arg(jid: str) -> str:
    """What ``GOWAClient.download_media`` expects as ``phone`` for a chat JID."""
    jid = jid or ""
    if jid.endswith("@g.us") and jid[:-5] and "@" not in jid[:-5] and "/" not in jid:
        return jid
    user = jid[:-len(_USER_SUFFIX)] if jid.endswith(_USER_SUFFIX) else ""
    if user.isdecimal():
        return user
    # shortcut: download_media appends @s.whatsapp.net, so @lid chats cannot be
    # addressed until gowa/client.py accepts a raw JID.
    raise RecoverError("unsupported_chat")


def db_path(deps, path: Path) -> str:
    """``statics/<media|operator>/...``: the form stored in ``messages.media_path``."""
    statics = Path(deps.statics_media_dir).resolve().parent
    return "statics/" + path.relative_to(statics).as_posix()


def eligible(row: dict) -> bool:
    """An imported media message of a kind we fetch that still has no file."""
    return bool(
        row.get("history_jid") and row.get("history_account") and row.get("msg_id")
        and row.get("media_type") in HISTORY_KINDS
        and not row.get("media_path") and not row.get("revoked")
        and row.get("media_state") != "removed"
    )


def _unique(directory: Path, ext: str) -> Path:
    target = directory / f"{uuid.uuid4().hex}{ext}"
    while target.exists():  # uuid4: not expected, but never overwrite
        target = directory / f"{uuid.uuid4().hex}{ext}"
    return target


def place(src: Path, *, media_type: str, outgoing: bool, private: bool, strict: bool,
          media_dir: Path, operator_dir: Path) -> Path:
    """Move a file GOWA just wrote to where it belongs; return the final path.

    ``strict`` checks that audio/image bytes are audio/image. ``private``
    (imported documents) goes to ``<root>/private/<random><ext>``, the extension
    proven by the content or :data:`file_manager.NEUTRAL_EXT`. Sent files go to
    the operator root; received audio/images stay in the media root.
    """
    if Path(media_dir).is_symlink() or (outgoing and Path(operator_dir).is_symlink()):
        raise RecoverError('outside_root')
    media_root = Path(media_dir).resolve()
    sniffed = file_manager.content_mime(src)
    if strict and media_type in ("image", "audio"):
        if not sniffed or not (sniffed.startswith(media_type + "/")
                               or (media_type == "audio" and sniffed == "video/mp4")):
            raise RecoverError("invalid_content")
    if private:
        directory = (Path(operator_dir) if outgoing else media_root).resolve() / file_manager.PROTECTED_DIR
        if directory.is_symlink():
            raise RecoverError("outside_root")
        directory.mkdir(parents=True, exist_ok=True)
        target = _unique(directory, file_manager.extension_for(sniffed) or file_manager.NEUTRAL_EXT)
    elif outgoing or strict:
        directory = Path(operator_dir).resolve() if outgoing else media_root
        directory.mkdir(parents=True, exist_ok=True)
        target = _unique(directory, file_manager.extension_for(sniffed) or file_manager.NEUTRAL_EXT)
    else:
        # Received audio/image: the place and name rule the Baixar button always had.
        return media_policy.settle_download(src, media_root)
    shutil.move(str(src), str(target))
    media_policy._prune_empty_dirs(src.parent, media_root)
    return target


def drop_new(deps, path: Path | None, started: float) -> None:
    """Delete a file this operation created that no message points at. Never raises."""
    try:
        if path is None or path.is_symlink() or not path.is_file():
            return
        if path.stat().st_mtime < started - 2:
            return  # older than this download: not ours
        if message_repo.paths_with_messages([db_path(deps, path)]):
            return
        path.unlink()
        media_root = Path(deps.statics_media_dir).resolve()
        if media_root in path.parents:
            media_policy._prune_empty_dirs(path.parent, media_root)
    except (OSError, ValueError) as e:
        logger.warning("[HistoryMedia] could not clean up a partial download: %s", type(e).__name__)


async def fetch_into_place(deps, *, msg_id: str, chat: str, media_type: str,
                           outgoing: bool = False, private: bool = False,
                           strict: bool = False) -> Path:
    """Download one message's file through GOWA and put it in place.

    The caller holds :func:`download_lock`. Raises ``GOWASendError`` from GOWA,
    :class:`RecoverError` for a bad id, answer or content. A cancel waits for
    the worker thread (it cannot be stopped) and deletes what it wrote.
    """
    if not _MSG_ID_RE.match(msg_id or ""):
        raise RecoverError("invalid_reference")
    media_dir, data_dir = deps.statics_media_dir, deps.settings.data_dir
    started = time.time()
    fut = asyncio.ensure_future(asyncio.to_thread(deps.gowa_client.download_media, msg_id, chat))
    try:
        info = await asyncio.shield(fut)
    except asyncio.CancelledError:
        try:
            late = await fut
            src = media_policy.is_discardable_path(late.get("file_path"), media_dir, data_dir)
            await asyncio.to_thread(drop_new, deps, src, started)
        except BaseException:  # noqa: BLE001 - only cleaning up; the cancel wins
            pass
        raise
    src = media_policy.is_discardable_path(info.get("file_path"), media_dir, data_dir)
    if src is None or file_manager.PROTECTED_DIR in src.relative_to(media_dir.resolve()).parts:
        raise RecoverError("outside_root")
    if src.stat().st_mtime < started - 2 or await asyncio.to_thread(message_repo.paths_with_messages, [db_path(deps, src)]):
        raise RecoverError("invalid_reference")
    try:
        return await asyncio.to_thread(
            place, src, media_type=media_type, outgoing=outgoing, private=private, strict=strict,
            media_dir=media_dir, operator_dir=deps.statics_senditems_dir)
    except BaseException:
        await asyncio.to_thread(drop_new, deps, src, started)
        raise


async def recover(deps, target: dict, check_account: Callable[[], Awaitable[object]]) -> int:
    """Fetch the file of one imported media message; return the bytes saved.

    ``0`` = skipped: not eligible, or it changed meanwhile (removed, fetched by
    Baixar, revoked). Raises ``GOWASendError`` (``expired``/``network``/``api``),
    :class:`RecoverError` (a ``ValueError``), or ``OSError`` with
    ``errno.ENOSPC`` when the disk is too full to go on. ``check_account`` is
    awaited before and after the download; what it raises propagates and the
    new file is removed.
    """
    if not eligible(target):
        return 0
    chat = chat_arg(target["history_jid"])
    if not _MSG_ID_RE.match(target["msg_id"]):
        raise RecoverError("invalid_reference")
    free = (await asyncio.to_thread(shutil.disk_usage, deps.statics_media_dir)).free
    if free < MIN_FREE_BYTES:
        raise OSError(errno.ENOSPC, "Pouco espaço livre em disco.")
    size = target.get("history_size") or 0
    if size and size > free - MIN_FREE_BYTES:
        raise RecoverError("too_large")

    async with download_lock(deps):
        current = await asyncio.to_thread(history_media_repo.get, target["id"])
        if not current or not eligible(current) or any(current[k] != target[k] for k in (
                "msg_id", "history_account", "history_jid", "role", "media_type")):
            return 0
        # Use the same quota as Files and the manual Baixar button, inside their shared lock.
        limit = await asyncio.to_thread(media_policy.disk_limit_bytes, deps.settings)
        if limit:
            used = await asyncio.to_thread(deps.file_manager.used_bytes, 0)
            if media_policy.storage_full(used, limit):
                raise RecoverError('storage_full')
            if size and size > limit - used:
                raise RecoverError('too_large')
        await check_account()
        started = time.time()
        path = await fetch_into_place(
            deps, msg_id=current["msg_id"], chat=chat, media_type=current["media_type"],
            outgoing=current["role"] != "user", private=current["media_type"] == "document",
            strict=True)
        try:
            await check_account()
            saved = (await asyncio.to_thread(path.stat)).st_size
            attached = await asyncio.to_thread(
                history_media_repo.attach, current["id"], current["msg_id"], db_path(deps, path))
        except BaseException:
            await asyncio.to_thread(drop_new, deps, path, started)
            raise
        if not attached:
            await asyncio.to_thread(drop_new, deps, path, started)
            return 0
    logger.info("[HistoryMedia] recovered a %s (%d bytes)", current["media_type"], saved)
    return saved
