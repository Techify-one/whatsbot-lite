"""Offline regression tests for global/per-contact automatic reply permissions."""

import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from agent.intent_config import detection_enabled
from agent.memory import ContactMemory
from db import init_db
from server.routes import webhook
from server.state import AppState


@pytest.mark.parametrize("legacy_mode", ["", "automatic", "assisted", "disabled"])
@pytest.mark.parametrize("auto_reply", [False, True])
@pytest.mark.parametrize("enabled", [None, False, True])
def test_legacy_mode_has_no_authority(legacy_mode: str, auto_reply: bool, enabled: bool | None) -> None:
    settings = {"intent_mode": legacy_mode, "auto_reply": auto_reply}
    if enabled is not None:
        settings["intent_classifier"] = {"enabled": enabled}
    assert detection_enabled(settings) is (enabled is True)


@pytest.fixture
def env(tmp_path, monkeypatch):
    init_db(tmp_path / "auto-reply.db")
    class Settings(dict):
        data_dir = tmp_path

    settings = Settings({
        "auto_reply": True,
        "default_ai_enabled": True,
        "intent_mode": "automatic",  # A saved value from the previous settings UI.
        "message_batch_delay": 0,
        "response_delay_min": 0,
        "response_delay_max": 0,
        "split_message_delay": 0,
        "split_messages": False,
        "image_transcription_enabled": False,
        "media_autodownload": {"image": {"individual": True, "group": True}},
    })
    contacts = {}

    def get_contact(phone: str) -> ContactMemory:
        if phone not in contacts:
            contacts[phone] = ContactMemory(phone, default_ai_enabled=settings["default_ai_enabled"])
        return contacts[phone]

    def save_reply(phone: str, text: str, **kwargs) -> None:
        get_contact(phone).add_message("assistant", text, **kwargs)

    handler = SimpleNamespace(
        _contacts=contacts, _get_contact=get_contact, api_key="test-key",
        aprocess_message=AsyncMock(return_value=SimpleNamespace(reply="Resposta automática", tool_calls=[])),
        save_assistant_message=MagicMock(side_effect=save_reply),
    )
    gowa = MagicMock()
    gowa.is_chat_archived.return_value = False
    gowa.send_message.return_value = {"results": {"message_id": "reply-id"}}
    ws = SimpleNamespace(broadcast=AsyncMock())
    state = AppState()

    async def passthrough(name: str, value, extras):
        return value

    monkeypatch.setattr(webhook, "apply_filter", passthrough)
    monkeypatch.setattr(webhook, "emit_with_filter", AsyncMock())
    monkeypatch.setattr(webhook, "astart_execution", AsyncMock(return_value="test-execution"))
    monkeypatch.setattr(webhook, "aend_execution", AsyncMock())
    monkeypatch.setattr(webhook, "atrack_step", AsyncMock())
    monkeypatch.setattr(webhook, "prune_executions", MagicMock())
    from fastapi import FastAPI
    app = FastAPI()
    deps = SimpleNamespace(settings=settings, agent_handler=handler, gowa_client=gowa,
                           ws_manager=ws, state=state, statics_media_dir=tmp_path)
    webhook.register_routes(app, deps)
    endpoint = next(route.endpoint for route in app.routes if route.path == "/api/webhook")

    async def receive(kind: str = "text", text: str = "Olá") -> None:
        payload = {"from": "5511999990001@s.whatsapp.net", "id": "incoming-id",
                   "body": text, "is_from_me": False}
        if kind == "image":
            payload["image"] = {"path": str(tmp_path / "photo.jpg")}
        result = await endpoint({"event": "message", "payload": payload})
        assert result["ok"], result
        await asyncio.gather(*list(state.processing_tasks.values()))

    return SimpleNamespace(settings=settings, handler=handler, gowa=gowa, ws=ws,
                           state=state, deps=deps, receive=receive, contact=lambda: get_contact("5511999990001"))


@pytest.mark.parametrize("kind", ["text", "image"])
@pytest.mark.parametrize("global_enabled,contact_enabled", [(False, True), (False, False), (True, False), (True, True)])
def test_both_switches_required_for_reply(env, kind: str, global_enabled: bool, contact_enabled: bool) -> None:
    env.settings["auto_reply"] = global_enabled
    # New contacts retain the configured initial state even while global replies are off.
    contact = env.contact()
    assert contact.ai_enabled is True
    if not contact_enabled:
        contact.set_ai_enabled(False)
    asyncio.run(env.receive(kind))
    allowed = global_enabled and contact_enabled
    assert env.handler.aprocess_message.await_count == int(allowed)
    assert env.gowa.send_message.call_count == int(allowed)
    assert any(message["role"] == "user" for message in contact.messages)
    assert contact.ai_enabled is contact_enabled


@pytest.mark.parametrize("switch", ["global", "contact"])
@pytest.mark.parametrize("phase", ["model", "before_send"])
def test_disabling_while_preparing_reply_stops_send(env, monkeypatch, switch: str, phase: str) -> None:
    def disable() -> None:
        if switch == "global":
            env.settings["auto_reply"] = False
        else:
            env.contact().set_ai_enabled(False)

    async def process(*args, **kwargs):
        if phase == "model":
            disable()
        return SimpleNamespace(reply="Não deve sair", tool_calls=[])

    async def filter_reply(name: str, value, extras):
        if phase == "before_send" and name == "filter.reply.part":
            disable()
        return value

    env.handler.aprocess_message.side_effect = process
    monkeypatch.setattr(webhook, "apply_filter", filter_reply)
    asyncio.run(env.receive())
    env.handler.aprocess_message.assert_awaited_once()
    env.gowa.send_message.assert_not_called()
    env.gowa.stop_chat_presence.assert_called()
    assert not any(message["role"] == "assistant" for message in env.contact().messages)
    assert env.state.msg_count == 0
    assert not env.state.recently_sent


@pytest.mark.parametrize("switch", ["global", "contact"])
def test_disabling_mid_split_preserves_only_delivered_parts(env, switch: str) -> None:
    env.settings["split_messages"] = True
    env.handler.aprocess_message.return_value.reply = '["Primeira parte", "Segunda parte"]'

    async def broadcast(event: str, data: dict) -> None:
        if event == "new_message" and data.get("message", {}).get("role") == "assistant":
            if switch == "global":
                env.settings["auto_reply"] = False
            else:
                env.contact().set_ai_enabled(False)

    env.ws.broadcast.side_effect = broadcast
    asyncio.run(env.receive())
    env.gowa.send_message.assert_called_once_with("5511999990001", "Primeira parte", None)
    assert [message["content"] for message in env.contact().messages
            if message["role"] == "assistant"] == ["Primeira parte"]
    assert env.state.msg_count == 1


@pytest.mark.parametrize("auto_reply", [False, True])
@pytest.mark.parametrize("outcome", ["no_match", "not_actionable", "unknown", "low_confidence", "error", "no_intents", "matched"])
def test_intent_only_webhook_never_falls_back_to_general_agent(env, auto_reply: bool, outcome: str) -> None:
    from agent.intent_classifier import Classification
    from agent.intent_schema import IntentDefinition
    from db.repositories import intent_repo

    env.settings.update(auto_reply=auto_reply, openrouter_api_key="test-key",
                        intent_classifier={"enabled": True})
    intention = IntentDefinition(id="meeting", name="Agendar reunião", description="Pedido de agendamento",
        enabled=True, allow_all_contacts=True, policy="automatic", action_type="text",
        response_text="Veja os horários disponíveis.").model_dump()
    if outcome != "no_intents":
        intent_repo.save_intent(intention)
    decision = Classification(intent_id="meeting" if outcome in {"matched", "not_actionable", "low_confidence"} else
                              "unknown" if outcome == "unknown" else None,
                              actionable=outcome in {"matched", "unknown", "low_confidence"},
                              confidence=.1 if outcome == "low_confidence" else .99)
    classifier = SimpleNamespace(classify=AsyncMock(return_value=decision))
    if outcome == "error":
        classifier.classify.side_effect = RuntimeError("classifier_unavailable")
    runtime = env.deps.intent_runtime
    runtime.classifier = classifier
    runtime.planner = AsyncMock(return_value={"reply":"Resposta gerada", "status":"completed"})
    asyncio.run(env.receive(text="Quero agendar uma reunião" if outcome == "matched" else "oi"))

    if auto_reply:
        # Global and contact AI on: the general AI answers and intent detection
        # does not even classify (see test_intent_webhook_state).
        env.handler.aprocess_message.assert_awaited_once()
        classifier.classify.assert_not_awaited()
        runtime.planner.assert_not_awaited()
        assert intent_repo.list_tasks() == []
        env.gowa.send_message.assert_called_once_with("5511999990001", "Resposta automática", None)
        return

    env.handler.aprocess_message.assert_not_awaited()
    assert runtime.planner.await_count == int(outcome == "matched")
    assert env.contact().ai_enabled is True
    assert any(message["role"] == "user" for message in env.contact().messages)
    if outcome == "matched":
        env.gowa.send_message.assert_called_once_with("5511999990001", "Resposta gerada", None)
        assert intent_repo.list_tasks()[0]["status"] == "completed"
    else:
        env.gowa.send_message.assert_not_called()
        assert intent_repo.list_tasks() == []
        assert not any(message["role"] == "assistant" for message in env.contact().messages)
