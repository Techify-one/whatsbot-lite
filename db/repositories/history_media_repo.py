"""Rows the history media recovery re-reads and attaches files to."""

from sqlalchemy import or_, select, update

from db.engine import get_engine
from db.tables import messages


def get(message_id: int) -> dict | None:
    """Current state of one message, re-read under the download lock."""
    with get_engine().connect() as conn:
        row = conn.execute(
            select(messages.c.id, messages.c.contact_id, messages.c.msg_id, messages.c.role,
                   messages.c.media_type, messages.c.media_path, messages.c.media_state,
                   messages.c.revoked, messages.c.history_jid, messages.c.history_account)
            .where(messages.c.id == message_id)
        ).mappings().first()
    return dict(row) if row else None


def attach(message_id: int, msg_id: str, media_path: str) -> bool:
    """Point the message at its recovered file, only if it is still waiting for one.

    False when it was revoked, got a file meanwhile or was removed in Arquivos:
    the caller then drops the new file instead of overwriting anything.
    """
    with get_engine().begin() as conn:
        result = conn.execute(
            update(messages)
            .where(messages.c.id == message_id, messages.c.msg_id == msg_id,
                   messages.c.media_path.is_(None), messages.c.revoked == 0,
                   or_(messages.c.media_state.is_(None), messages.c.media_state != "removed"))
            .values(media_path=media_path, media_state=None)
        )
    return result.rowcount == 1
