"""Keep tracked group subjects in sync with the connected WhatsApp account."""

import asyncio
import re
from collections.abc import Mapping

from db.repositories import contact_repo
from gowa.client import group_name_from_info

GROUP_LOOKUP_TIMEOUT = 4.0
_GROUP_JID = re.compile(r"[0-9]+(?:-[0-9]+)?@g\.us")


def is_group_jid(phone: object) -> bool:
    return isinstance(phone, str) and _GROUP_JID.fullmatch(phone) is not None


async def apply_names(deps, previous: Mapping[str, str], names: Mapping[str, str]) -> int:
    """Persist confirmed names and update the conversation list and header live."""
    changes = {
        phone: (previous[phone], name) for phone, name in names.items()
        if phone in previous and is_group_jid(phone) and isinstance(name, str) and name.strip()
        and name != phone and name != previous[phone]
    }
    if not changes:
        return 0
    async with deps.state.group_names_lock:
        updated = await asyncio.to_thread(contact_repo.update_group_names, changes)
        for phone, name in updated.items():
            cached = deps.agent_handler._contacts.get(phone)
            if cached is not None:
                cached.group_name = name
                cached.is_group = True
        if updated:
            await deps.ws_manager.broadcast("group_names_updated", {"names": updated})
    return len(updated)


async def refresh_one(deps, phone: str, *, previous_name: str | None = None,
                      timeout: float = GROUP_LOOKUP_TIMEOUT) -> dict | None:
    """Read one live group, returning the same metadata for the permission check."""
    if previous_name is None:
        row = await asyncio.to_thread(contact_repo.get_by_phone, phone)
        if row is None:
            return None
        previous_name = row["group_name"]
    info = await asyncio.wait_for(
        asyncio.to_thread(deps.gowa_client.get_group_info, phone), timeout=timeout,
    )
    if not isinstance(info, dict) or not info:
        return None
    await apply_names(deps, {phone: previous_name}, {phone: group_name_from_info(info)})
    return info


async def sync_joined(deps) -> int:
    """Check known chats in one GOWA call, including archived and inactive groups."""
    previous = await asyncio.to_thread(contact_repo.group_names)
    if not previous:
        return 0
    joined = await asyncio.to_thread(deps.gowa_client.get_joined_groups)
    # The catalog is capped by WhatsApp. Missing groups and rows with no
    # subject (the client returns the JID as a placeholder) keep their name.
    names = {row["id"]: row["name"] for row in joined}
    return await apply_names(deps, previous, names)
