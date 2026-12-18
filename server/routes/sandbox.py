"""Sandbox — a simulated WhatsApp customer.

The Sandbox screen plays the customer's phone. It does NOT have its own
message pipeline: everything the customer does (text, media, typing, read
receipts, reactions, revokes) is POSTed to ``/api/webhook`` in the same shape
GOWA uses, so the global auto-reply switch, the per-conversation AI switch,
batching, media policy, intents and plugins all behave exactly as with a real
number.

Outbound is handled by :class:`gowa.sandbox.SandboxRoutingClient`, which sits
in place of the GOWA client: anything sent to a number flagged here reaches the
Sandbox screen as a ``sandbox_event`` instead of WhatsApp. Private notes,
transcription cards and tool calls never go through the GOWA client, so the
simulated customer never sees them — same as on a real phone.

The routes below only do what GOWA itself does outside the webhook:

* ``/api/sandbox/session`` — flag the number as sandbox (routing on);
* ``/api/sandbox/release`` — unflag it (routing off);
* ``/api/sandbox/upload`` — store a customer file in ``statics/media`` the way
  GOWA's auto-download does, returning the ``path`` for the webhook payload;
* ``/api/sandbox/clear`` — wipe the test conversation.
"""

import asyncio
import logging
import mimetypes
import time
import uuid
from pathlib import Path

from fastapi import File, Form, UploadFile

from db.repositories import contact_repo, message_repo
from gowa.sandbox import SANDBOX_CONTACT_PREFIX, phone_of  # noqa: F401  (re-exported)
from server.helpers import _ok, _err

logger = logging.getLogger(__name__)

MAX_UPLOAD_BYTES = 64 * 1024 * 1024
_UPLOAD_KINDS = ("image", "audio", "document", "video")


def _clean_phone(raw: str) -> str:
    return "".join(c for c in (raw or "") if c.isdigit())


def register_routes(app, deps):
    agent_handler = deps.agent_handler
    gowa_client = deps.gowa_client
    statics_media_dir = deps.statics_media_dir

    def _router():
        """The sandbox-aware GOWA client (None if the app was built without it)."""
        return gowa_client if hasattr(gowa_client, "register") else None

    @app.post("/api/sandbox/session")
    async def sandbox_session(body: dict):
        """Start (or resume) simulating the customer ``phone``.

        A number that already has a real conversation is refused unless
        ``force`` is set: once flagged, every reply to it goes to the Sandbox
        and no longer to WhatsApp.
        """
        phone = _clean_phone(body.get("phone"))
        if len(phone) < 8:
            return _err("Informe um número com DDI e DDD (ex.: 5511999999999).")
        router = _router()
        if router is None:
            return _err("Sandbox indisponível.", status=500)
        already = await asyncio.to_thread(router.is_sandbox, phone)
        if not already and not body.get("force"):
            row = await asyncio.to_thread(contact_repo.get_by_phone, phone)
            if row and await asyncio.to_thread(message_repo.get_last, row["id"]):
                return _err(
                    "Este número já tem uma conversa real. Se continuar, as respostas "
                    "para ele vão para o Sandbox e não para o WhatsApp.",
                    status=409, error_code="real_conversation",
                )
        await asyncio.to_thread(router.register, phone)
        ai_enabled = body.get("ai_enabled")
        if isinstance(ai_enabled, bool):
            # Chosen on the start form: creates the contact (if new) with the
            # per-conversation AI switch already set.
            def _apply_ai() -> None:
                agent_handler._get_contact(phone).set_ai_enabled(ai_enabled)
            await asyncio.to_thread(_apply_ai)
        row = await asyncio.to_thread(contact_repo.get_by_phone, phone)
        return _ok({
            "phone": phone,
            "jid": f"{phone}@s.whatsapp.net",
            "contact_id": (row or {}).get("id"),
            "bot_name": deps.state.bot_name or "",
        })

    @app.post("/api/sandbox/release")
    async def sandbox_release(body: dict):
        """Stop simulating ``phone``: from now on it is a normal WhatsApp number."""
        phone = _clean_phone(body.get("phone"))
        router = _router()
        if not phone or router is None:
            return _err("Campo 'phone' é obrigatório.")
        await asyncio.to_thread(router.unregister, phone)
        return _ok({"phone": phone})

    @app.post("/api/sandbox/upload")
    async def sandbox_upload(
        phone: str = Form(...),
        kind: str = Form("document"),
        file: UploadFile = File(...),
    ):
        """Store a file the simulated customer sends, like GOWA's auto-download.

        Returns the ``path`` to put in the webhook payload. The file lands in
        ``statics/media`` with a GOWA-style name, so the download policy, the
        transcription and the Files screen treat it like any received file.
        """
        phone = _clean_phone(phone)
        router = _router()
        if not phone or router is None or not await asyncio.to_thread(router.is_sandbox, phone):
            return _err("Inicie o Sandbox para este número antes de enviar arquivos.", status=400)
        if kind not in _UPLOAD_KINDS:
            return _err("Tipo de arquivo inválido.")
        content = await file.read(MAX_UPLOAD_BYTES + 1)
        if len(content) > MAX_UPLOAD_BYTES:
            return _err("Arquivo grande demais para o Sandbox (máx. 64 MB).", status=413)
        if not content:
            return _err("Arquivo vazio.")
        original = Path(file.filename or "").name
        default_ext = {"image": ".jpg", "audio": ".ogg", "video": ".mp4"}.get(kind, ".bin")
        # Imported here: portability.media imports server.file_manager, which
        # loads the server package (and this module) — a top-level import cycles.
        from portability.media import safe_extension
        ext = safe_extension(original) if Path(original).suffix else default_ext
        if ext == ".bin" and kind != "document":
            ext = default_ext
        name = f"{int(time.time())}-{uuid.uuid4()}{ext}"
        statics_media_dir.mkdir(parents=True, exist_ok=True)
        await asyncio.to_thread((statics_media_dir / name).write_bytes, content)
        mimetype = (file.content_type or "").split(";")[0].strip() \
            or mimetypes.guess_type(original or name)[0] or "application/octet-stream"
        logger.info("[Sandbox] %s stored for %s (%d bytes)", kind, phone, len(content))
        return _ok({
            "path": f"statics/media/{name}",
            "mimetype": mimetype,
            "file_name": original or name,
            "file_size": len(content),
        })

    def _customer_view(phone: str, limit: int) -> list[dict]:
        """The conversation as the customer's phone shows it.

        Only what crossed the wire: the customer's own messages and what the
        business actually sent (AI, operator, plugins). Private notes,
        transcription cards, tool calls, notices and failed sends stay out.
        Reactions are seen from the customer's side: ``me`` is the customer,
        ``business`` the other end.
        """
        from sqlalchemy import select
        from db.engine import get_engine
        from db.tables import unread_msg_ids

        row = contact_repo.get_by_phone(phone)
        if not row:
            return []
        page = message_repo.get_page(row["id"], limit)
        with get_engine().connect() as conn:
            unread = {r.msg_id for r in conn.execute(
                select(unread_msg_ids.c.msg_id).where(unread_msg_ids.c.contact_id == row["id"]))}
        out: list[dict] = []
        for m in page["messages"]:
            role = m.get("role")
            if role not in ("user", "assistant"):
                continue
            if role == "assistant" and m.get("status") == "failed":
                continue
            view = dict(m)
            if view.get("revoked") and view.get("revoke_scope") == "me":
                # "Delete for me" on the business side: the customer still has it.
                view.pop("revoked", None)
                view.pop("revoke_scope", None)
            if role == "user":
                view["status"] = "delivered" if m.get("msg_id") in unread else "read"
            reactions = {}
            for emoji, who in (m.get("reactions") or {}).items():
                mapped = ["business" if r == "me" else ("me" if r == phone else r) for r in who]
                reactions[emoji] = mapped
            if reactions:
                view["reactions"] = reactions
            out.append(view)
        return out

    @app.get("/api/sandbox/history")
    async def sandbox_history(phone: str, limit: int = 200):
        """Recent messages of a sandbox number, as the simulated customer sees them."""
        phone = _clean_phone(phone)
        if not phone:
            return _err("Campo 'phone' é obrigatório.")
        limit = max(1, min(int(limit), 300))
        messages = await asyncio.to_thread(_customer_view, phone, limit)
        row = await asyncio.to_thread(contact_repo.get_by_phone, phone)
        return _ok({
            "phone": phone,
            "messages": messages,
            "contact_id": (row or {}).get("id"),
            "ai_enabled": bool((row or {}).get("ai_enabled", deps.settings.get("default_ai_enabled", True))),
            "contact_exists": row is not None,
            "auto_reply": bool(deps.settings.get("auto_reply", False)),
            "sandbox_auto_reply": bool(deps.settings.get("sandbox_auto_reply", False)),
            "bot_name": deps.state.bot_name or "",
        })

    @app.put("/api/sandbox/settings")
    async def sandbox_settings(body: dict):
        """Sandbox-only AI switch: answers simulated numbers without turning the
        AI on for real customers (those keep following ``auto_reply``)."""
        value = body.get("auto_reply")
        if not isinstance(value, bool):
            return _err("Campo 'auto_reply' deve ser true ou false.")
        deps.settings.set("sandbox_auto_reply", value)
        logger.info("[Sandbox] AI for sandbox numbers %s", "on" if value else "off")
        return _ok({"sandbox_auto_reply": value})

    @app.post("/api/sandbox/clear")
    async def sandbox_clear(body: dict):
        """Clear the conversation history of a sandbox number."""
        phone = _clean_phone(body.get("phone"))
        if not phone:
            return _err("Campo 'phone' é obrigatório.")
        router = _router()
        if router is not None and not await asyncio.to_thread(router.is_sandbox, phone):
            return _err("Só é possível limpar conversas de teste do Sandbox.", status=400)
        if body.get("delete_contact") is True:
            def _delete() -> bool:
                row = contact_repo.get_by_phone(phone)
                if row is None:
                    return False
                contact_repo.delete(row["id"])
                agent_handler._contacts.pop(phone, None)
                return True
            deleted = await asyncio.to_thread(_delete)
            if deleted:
                logger.info("[Sandbox] Deleted sandbox contact %s", phone)
                await deps.ws_manager.broadcast("contact_deleted", {"phone": phone})
            return _ok({"message": "Contato apagado.", "contact_deleted": deleted})
        await asyncio.to_thread(agent_handler.clear_conversation, phone)
        return _ok({"message": "Conversa limpa."})
