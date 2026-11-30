"""GOWA client wrapper that routes sandbox numbers to the Sandbox screen.

The Sandbox simulates a real WhatsApp customer. Inbound messages from the
simulated phone are POSTed by the Sandbox screen to ``/api/webhook`` in the
same shape GOWA uses, so they go through exactly the same pipeline (global
auto-reply switch, per-contact AI switch, batching, typing, plugins, media
policy...).

Outbound traffic is the mirror image: every part of the app talks to the
WhatsApp bridge through ``gowa_client``. This wrapper sits in its place. For a
number flagged as sandbox (config key ``sandbox_contact.<phone>``) the call
never reaches GOWA: it is turned into a ``sandbox_event`` WebSocket event that
the Sandbox screen renders, and a GOWA-shaped response (with a message id) is
returned. Any other number, and every non per-chat call, goes to the real GOWA
client unchanged.

Only what a customer would see on their phone is emitted: texts, media,
"typing...", read receipts of their messages, reactions and revokes. "Delete
for me" and anything panel-only stays on the operator side.
"""

from __future__ import annotations

import asyncio
import logging
import shutil
import threading
import time
import uuid
from pathlib import Path
from typing import Any

from gowa.client import GOWASendError

logger = logging.getLogger(__name__)

SANDBOX_CONTACT_PREFIX = "sandbox_contact."


def phone_of(target: str) -> str:
    """Bare conversation key from a phone or JID (``5511...@s.whatsapp.net``)."""
    if not isinstance(target, str):
        return ""
    target = target.strip()
    if "@g.us" in target:
        return target
    return target.split("@")[0].split(":")[0].replace("+", "").replace(" ", "").replace("-", "")


def new_message_id() -> str:
    """Id in the style WhatsApp Web uses (``3EB0`` + upper hex)."""
    return "3EB0" + uuid.uuid4().hex[:18].upper()


class SandboxRoutingClient:
    """Drop-in replacement for :class:`gowa.client.GOWAClient`."""

    def __init__(self, real: Any, data_dir: Path | None = None):
        self._real = real
        self._data_dir = Path(data_dir) if data_dir else None
        self._phones: set[str] | None = None
        self._lock = threading.Lock()
        self._ws_manager = None
        self._loop: asyncio.AbstractEventLoop | None = None

    # ── wiring ──────────────────────────────────────────────────────

    def bind(self, ws_manager: Any, loop: asyncio.AbstractEventLoop) -> None:
        self._ws_manager = ws_manager
        self._loop = loop

    def __getattr__(self, name: str) -> Any:
        # Everything not intercepted below (status, QR, chats, groups...) is GOWA's.
        return getattr(self._real, name)

    # ── sandbox registry ────────────────────────────────────────────

    def _load(self) -> set[str]:
        with self._lock:
            if self._phones is None:
                phones: set[str] = set()
                try:
                    from db.repositories import config_repo
                    for key, value in config_repo.get_all().items():
                        if key.startswith(SANDBOX_CONTACT_PREFIX) and value:
                            phones.add(key[len(SANDBOX_CONTACT_PREFIX):])
                except Exception as e:  # DB not ready yet: retry on the next call
                    logger.debug("sandbox registry not loaded: %s", e)
                    return phones
                self._phones = phones
            return self._phones

    def is_sandbox(self, target: str) -> bool:
        phone = phone_of(target)
        return bool(phone) and phone in self._load()

    def register(self, phone: str) -> None:
        from db.repositories import config_repo
        config_repo.set(f"{SANDBOX_CONTACT_PREFIX}{phone}", True)
        self._load()
        with self._lock:
            if self._phones is not None:
                self._phones.add(phone)

    def unregister(self, phone: str) -> None:
        from db.repositories import config_repo
        config_repo.delete(f"{SANDBOX_CONTACT_PREFIX}{phone}")
        with self._lock:
            if self._phones is not None:
                self._phones.discard(phone)

    # ── event delivery ──────────────────────────────────────────────

    def _emit(self, phone: str, kind: str, **data: Any) -> None:
        payload = {"phone": phone, "kind": kind, "ts": time.time(), **data}
        ws, loop = self._ws_manager, self._loop
        if ws is None or loop is None or loop.is_closed():
            return
        coro = ws.broadcast("sandbox_event", payload)
        try:
            running = asyncio.get_running_loop()
        except RuntimeError:
            running = None
        try:
            if running is loop:
                loop.create_task(coro)
            else:
                asyncio.run_coroutine_threadsafe(coro, loop)
        except Exception as e:
            coro.close()
            logger.debug("sandbox event not delivered: %s", e)

    def _sent(self, phone: str, kind: str, **data: Any) -> dict:
        msg_id = new_message_id()
        self._emit(phone, kind, msg_id=msg_id, **data)
        logger.info("[Sandbox] %s delivered to the sandbox screen for %s", kind, phone)
        return {"code": "SUCCESS", "message": "Success",
                "results": {"message_id": msg_id, "status": "sandbox"}}

    def _public_path(self, file_path: str) -> str:
        """Path under ``statics/`` the browser can load (copies when outside)."""
        p = Path(file_path)
        if self._data_dir is None:
            return str(file_path)
        statics = (self._data_dir / "statics").resolve()
        try:
            resolved = (p if p.is_absolute() else self._data_dir / p).resolve()
            return "statics/" + resolved.relative_to(statics).as_posix()
        except (ValueError, OSError):
            pass
        dest_dir = statics / "operator"
        dest_dir.mkdir(parents=True, exist_ok=True)
        dest = dest_dir / f"sandbox-{uuid.uuid4().hex}{p.suffix}"
        try:
            shutil.copyfile(p, dest)
        except OSError as e:
            raise GOWASendError(f"Arquivo indisponível: {e}", error_type="unknown")
        return f"statics/operator/{dest.name}"

    # ── messages ────────────────────────────────────────────────────

    def send_message(self, phone: str, text: str, mentions: list[str] | None = None,
                     reply_message_id: str | None = None) -> dict:
        if not self.is_sandbox(phone):
            return self._real.send_message(phone, text, mentions, reply_message_id)
        return self._sent(phone_of(phone), "message", text=text,
                          reply_to_msg_id=reply_message_id or None)

    def send_image(self, phone: str, image_path: str, caption: str = "") -> dict:
        if not self.is_sandbox(phone):
            return self._real.send_image(phone, image_path, caption)
        return self._sent(phone_of(phone), "media", media_type="image",
                          media_path=self._public_path(image_path), caption=caption or "")

    def send_file(self, phone: str, file_path: str, caption: str = "",
                  filename: str | None = None) -> dict:
        if not self.is_sandbox(phone):
            return self._real.send_file(phone, file_path, caption, filename)
        return self._sent(phone_of(phone), "media", media_type="document",
                          media_path=self._public_path(file_path), caption=caption or "",
                          file_name=filename or Path(file_path).name)

    def send_video(self, phone: str, video_path: str, caption: str = "") -> dict:
        if not self.is_sandbox(phone):
            return self._real.send_video(phone, video_path, caption)
        return self._sent(phone_of(phone), "media", media_type="video",
                          media_path=self._public_path(video_path), caption=caption or "")

    def send_audio(self, phone: str, audio_path: str) -> dict:
        if not self.is_sandbox(phone):
            return self._real.send_audio(phone, audio_path)
        return self._sent(phone_of(phone), "media", media_type="audio",
                          media_path=self._public_path(audio_path), caption="")

    def mark_as_read(self, message_id: str, phone: str) -> dict | None:
        if not self.is_sandbox(phone):
            return self._real.mark_as_read(message_id, phone)
        self._emit(phone_of(phone), "read", msg_ids=[message_id])
        return {"code": "SUCCESS"}

    def revoke_message(self, message_id: str, phone: str) -> dict | None:
        if not self.is_sandbox(phone):
            return self._real.revoke_message(message_id, phone)
        self._emit(phone_of(phone), "revoke", msg_id=message_id)
        return {"code": "SUCCESS"}

    def delete_message(self, message_id: str, phone: str) -> dict | None:
        # "Delete for me" only touches the business device: the customer sees nothing.
        if not self.is_sandbox(phone):
            return self._real.delete_message(message_id, phone)
        return {"code": "SUCCESS"}

    def react_to_message(self, message_id: str, phone: str, emoji: str) -> dict | None:
        if not self.is_sandbox(phone):
            return self._real.react_to_message(message_id, phone, emoji)
        self._emit(phone_of(phone), "reaction", msg_id=message_id, emoji=emoji or "")
        return {"code": "SUCCESS"}

    # ── presence ────────────────────────────────────────────────────

    def send_chat_presence(self, phone: str, action: str = "start") -> dict | None:
        if not self.is_sandbox(phone):
            return self._real.send_chat_presence(phone, action)
        self._emit(phone_of(phone), "presence",
                   state="composing" if action == "start" else "paused")
        return {"code": "SUCCESS"}

    def stop_chat_presence(self, phone: str) -> dict | None:
        return self.send_chat_presence(phone, "stop")

    # ── per-chat lookups (a sandbox number does not exist on WhatsApp) ──

    def is_chat_archived(self, jid: str) -> bool:
        if self.is_sandbox(jid):
            return False
        return self._real.is_chat_archived(jid)

    def get_message_filename(self, chat_jid: str, msg_id: str) -> str:
        # The sandbox sends the file name inside the webhook payload already.
        if self.is_sandbox(chat_jid):
            return ""
        return self._real.get_message_filename(chat_jid, msg_id)

    def download_media(self, msg_id: str, phone: str) -> dict:
        if self.is_sandbox(phone):
            raise GOWASendError("Conversa de teste: não há arquivo no WhatsApp.",
                                error_type="expired")
        return self._real.download_media(msg_id, phone)

    def get_avatar(self, phone: str, is_preview: bool = True) -> bytes | None:
        if self.is_sandbox(phone):
            return None
        return self._real.get_avatar(phone, is_preview)
