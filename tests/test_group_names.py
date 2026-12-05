"""Group subject regressions with a temporary DB and a simulated GOWA."""

import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import httpx
import pytest
from fastapi import FastAPI

import db.engine as db_engine
from agent.memory import ContactMemory
from db import init_db
from db.repositories import contact_repo, message_repo
from gowa.client import GOWAClient
from server import group_names
from server.routes import contacts, webhook
from server.state import AppState

GROUP = "120363000000000001@g.us"
ARCHIVED = "120363000000000002@g.us"
MISSING = "120363000000000003@g.us"
UNKNOWN = "120363000000000004@g.us"
PERSON = "5511999990000"


@pytest.fixture
def env(tmp_path, monkeypatch):
    for attr in ("_engine", "_db_url", "_sqlite_path"):
        monkeypatch.setattr(db_engine, attr, None)
    init_db(tmp_path / "test.db")

    class Settings(dict):
        data_dir = tmp_path

    gowa = GOWAClient()
    monkeypatch.setattr(gowa, "_request", Mock())
    monkeypatch.setattr(gowa, "get_avatar", Mock(return_value=None))
    deps = SimpleNamespace(
        gowa_client=gowa, state=AppState(), settings=Settings(auto_reply=False),
        agent_handler=SimpleNamespace(_contacts={}),
        ws_manager=SimpleNamespace(broadcast=AsyncMock()),
        statics_media_dir=tmp_path, statics_senditems_dir=tmp_path,
    )
    app = FastAPI()
    webhook.register_routes(app, deps)
    contacts.register_routes(app, deps)
    yield deps, httpx.ASGITransport(app=app)
    db_engine.get_engine().dispose()


def seed(phone: str, name: str, *, archived: bool = False) -> dict:
    row = contact_repo.get_or_create(phone, default_ai_enabled=False)
    contact_repo.update(row["id"], is_group=1, group_name=name, is_archived=int(archived),
                        is_pinned=1, unread_count=2, can_send=0)
    return contact_repo.get_by_phone(phone)


def test_group_info_event_rechecks_live_name_and_keeps_conversation(env) -> None:
    deps, transport = env
    row = seed(GROUP, "Grupo antigo")
    message_repo.add(row["id"], "user", "Histórico preservado", msg_id="synthetic-id")
    before = message_repo.get_all(row["id"])
    cached = deps.agent_handler._contacts[GROUP] = ContactMemory(GROUP)
    stale = ContactMemory(GROUP)
    request = deps.gowa_client._request
    request.return_value = {"results": {"Name": "Equipe São Paulo", "Topic": "Descrição"}}

    async def run() -> None:
        async with httpx.AsyncClient(transport=transport, base_url="http://offline.test") as client:
            payload = {"chat_id": GROUP, "name": "Nome contido no aviso", "name_set_by": "12345@lid"}
            event = {"event": "group.info", "timestamp": "2026-12-05T11:00:00Z", "payload": payload}
            response = await client.post("/api/webhook", json=event)
            assert response.json()["data"]["status"] == "group_info"
            request.assert_called_once_with("GET", "/group/info", params={"group_id": GROUP})
            # A delayed or duplicate notification does not put its subject back.
            await client.post("/api/webhook", json=event)
            request.reset_mock()
            for ignored in ({"chat_id": UNKNOWN, "name": "Desconhecido"},
                            {"chat_id": PERSON, "name": "Pessoa"},
                            {"chat_id": GROUP, "name": "   "},
                            {"chat_id": GROUP, "name": "Equipe São Paulo"}):
                response = await client.post("/api/webhook", json={**event, "payload": ignored})
                assert response.status_code == 200
            request.assert_not_called()

    asyncio.run(run())
    assert contact_repo.get_by_phone(GROUP) == {**row, "group_name": "Equipe São Paulo"}
    assert contact_repo.get_by_phone(UNKNOWN) is None
    assert message_repo.get_all(row["id"]) == before
    assert cached.group_name == "Equipe São Paulo"
    deps.ws_manager.broadcast.assert_awaited_once_with("group_names_updated", {"names": {GROUP: "Equipe São Paulo"}})
    stale.save()  # A write from a ContactMemory loaded before the rename must not revert it.
    assert contact_repo.get_by_phone(GROUP)["group_name"] == "Equipe São Paulo"


def test_opening_group_repairs_old_name_even_without_bot_identity(env) -> None:
    deps, transport = env
    before = seed(GROUP, "Grupo antigo")
    deps.gowa_client._request.return_value = {"results": {"Name": "Grupo novo", "Topic": "Outra coisa"}}

    async def run() -> None:
        async with httpx.AsyncClient(transport=transport, base_url="http://offline.test") as client:
            result = await client.get(f"/api/contacts/{GROUP}?mark_read=false&limit=15")
            data = result.json()["data"]
            assert data["id"] == before["id"]
            assert data["group_name"] == "Grupo novo"
            assert data["unread_count"] == 2
            assert data["can_send"] is False  # No bot identity; keep the stored permission.
            result = await client.get("/api/contacts", params={"q": "grupo novo"})
            assert [c["name"] for c in result.json()["data"]] == ["Grupo novo"]
            result = await client.get("/api/contacts", params={"q": "grupo antigo"})
            assert result.json()["data"] == []

    asyncio.run(run())
    deps.gowa_client._request.assert_called_once_with("GET", "/group/info", params={"group_id": GROUP})


def test_batch_poll_only_updates_saved_groups_with_a_subject(env) -> None:
    deps, _ = env
    before = seed(GROUP, "Já atualizado")
    archived = seed(ARCHIVED, "Grupo arquivado", archived=True)
    missing = seed(MISSING, "Não retornou no catálogo")
    contact_repo.get_or_create(PERSON)
    deps.gowa_client._request.return_value = {"results": {"data": [
        {"JID": GROUP, "Topic": "Não é o nome"},
        {"jid": ARCHIVED, "GroupName": {"Name": "Equipe arquivada"}},
        {"JID": UNKNOWN, "Name": "Não criar"},
        {"JID": f"{PERSON}@s.whatsapp.net", "Name": "Não é um grupo"},
    ]}}

    assert asyncio.run(group_names.sync_joined(deps)) == 1
    deps.gowa_client._request.assert_called_once_with("GET", "/user/my/groups", raise_on_error=True)
    assert contact_repo.get_by_phone(ARCHIVED) == {**archived, "group_name": "Equipe arquivada"}
    assert contact_repo.get_by_phone(GROUP) == before
    assert contact_repo.get_by_phone(MISSING) == missing
    assert contact_repo.get_by_phone(UNKNOWN) is None
    deps.ws_manager.broadcast.assert_awaited_once_with("group_names_updated", {"names": {ARCHIVED: "Equipe arquivada"}})
    assert asyncio.run(group_names.sync_joined(deps)) == 0
    assert deps.ws_manager.broadcast.await_count == 1


def test_slow_batch_cannot_undo_a_newer_name(env) -> None:
    deps, _ = env
    seed(GROUP, "Antigo")
    snapshot = contact_repo.group_names()
    current = {GROUP: "Atual"}
    assert asyncio.run(group_names.apply_names(deps, snapshot, current)) == 1
    assert asyncio.run(group_names.apply_names(deps, snapshot, {GROUP: "Resposta atrasada"})) == 0
    assert contact_repo.get_by_phone(GROUP)["group_name"] == "Atual"
    deps.ws_manager.broadcast.assert_awaited_once_with("group_names_updated", {"names": current})
