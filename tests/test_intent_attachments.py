"""Files attached to an intention: storage, validation, routes, runtime and webhook send (offline)."""
import asyncio
import copy
import json
import time
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from agent import intent_attachments as ia
from agent.intent_runtime import IntentRuntime
from agent.intent_schema import validate_definition

PNG = b"\x89PNG\r\n\x1a\n" + b"\0" * 32
PDF = b"%PDF-1.4\n" + b"x" * 64

@pytest.fixture(autouse=True)
def files_dir(tmp_path, monkeypatch):
    root = tmp_path / "intent_files"
    monkeypatch.setenv("WHATSBOT_INTENT_FILES_DIR", str(root))
    return root

def stored(name, data, mime=None):
    return ia.store(name, [data], mime=mime)

# ── storage and validation ───────────────────────────────────────────

def test_store_names_kinds_and_rejects_active_content(files_dir):
    photo = stored("Cardápio_2026.png", PNG)
    assert photo["kind"] == "image" and photo["name"] == "Cardápio 2026" and photo["size"] == len(PNG)
    assert ia.path_for(photo["id"]).read_bytes() == PNG
    assert stored("aula.mp4", b"v" * 10)["kind"] == "video"
    assert stored("voz.ogg", b"a" * 10)["kind"] == "audio"
    assert stored("contrato.pdf", PDF)["kind"] == "document"
    # Formats GOWA does not send as photo/video still go, as a document.
    assert stored("foto.webp", b"w" * 10)["kind"] == "document"
    assert stored("filme.mov", b"m" * 10)["kind"] == "document"
    page = stored("pagina.html", b"<script>alert(1)</script>")
    assert page["id"].endswith(".bin") and page["file_name"] == "pagina.bin" and page["kind"] == "document"
    with pytest.raises(ia.AttachmentError):
        stored("vazio.txt", b"")
    assert not any(p.name.endswith(".part") for p in files_dir.iterdir())

def test_store_enforces_size_while_writing(monkeypatch, files_dir):
    monkeypatch.setattr(ia, "MAX_FILE_BYTES", 10)
    with pytest.raises(ia.AttachmentError):
        ia.store("grande.pdf", [b"12345", b"678901"])
    assert list(files_dir.iterdir()) == []

def test_path_for_refuses_anything_not_an_attachment(files_dir):
    files_dir.mkdir(parents=True, exist_ok=True)
    for bad in ("../etc/passwd", "a" * 32, "x.png", None, 7, "0" * 32 + ".png/../../x"):
        assert ia.path_for(bad) is None
    link = files_dir / ("0" * 32 + ".png")
    link.symlink_to(files_dir.parent / "elsewhere.png")
    (files_dir.parent / "elsewhere.png").write_bytes(PNG)
    assert ia.path_for(link.name) is None

def test_normalize_requires_unique_names_and_existing_files():
    a, b = stored("a.png", PNG), stored("b.pdf", PDF)
    out = ia.normalize([{**a, "name": " Cardápio  do dia ", "kind": "audio", "size": 1}, {**b, "name": "Contrato"}])
    assert out[0]["name"] == "Cardápio do dia" and out[0]["kind"] == "image" and out[0]["size"] == len(PNG)
    for items in ([{**a, "name": ""}], [{**a, "name": "X"}, {**b, "name": "x"}],
                  [{**a, "name": "X"}, {**a, "name": "Y"}], [{"id": "f" * 32 + ".png", "name": "Z"}],
                  [{**a, "name": "N%d" % i} for i in range(11)], "texto"):
        with pytest.raises(ia.AttachmentError):
            ia.normalize(items)
    assert ia.normalize(None) == []

def test_resolve_by_name_ignores_case_and_accents_and_rejects_unknown():
    a, b = stored("a.png", PNG), stored("b.pdf", PDF)
    items = ia.normalize([{**a, "name": "Cardápio"}, {**b, "name": "Contrato"}])
    assert [x["name"] for x in ia.resolve(items, ["CARDAPIO", "contrato", "Cardápio"])] == ["Cardápio", "Contrato"]
    assert ia.resolve(items, "contrato")[0]["name"] == "Contrato"
    assert ia.resolve(items, None) == [] and ia.resolve(items, []) == []
    for bad in (["Tabela"], [3], {"x": 1}):
        with pytest.raises(ia.AttachmentError):
            ia.resolve(items, bad)
    assert ia.for_prompt(items) == [{"name": "Cardápio", "type": "Foto"}, {"name": "Contrato", "type": "Documento"}]
    assert "id" not in json.dumps(ia.for_prompt(items))

def test_definition_checks_cited_names_against_attachments():
    photo = stored("menu.png", PNG)
    base = dict(id="cardapio", name="Cardápio", description="Pedir cardápio", action_type="text",
                enabled=True, allow_all_contacts=True)
    ok = validate_definition({**base, "response_text": "Envie [arquivo: menu]", "attachments": [{**photo, "name": "Menu"}]}, set())
    assert ok["attachments"][0]["name"] == "Menu"
    with pytest.raises(ValueError, match="Tabela"):
        validate_definition({**base, "response_text": "Envie [arquivo: Tabela]", "attachments": [{**photo, "name": "Menu"}]}, set())
    assert validate_definition({**base, "response_text": "Sem arquivos"}, set())["attachments"] == []

def test_cleanup_keeps_referenced_and_fresh_uploads(files_dir):
    keep, old, fresh, dropped = (stored(n, PNG) for n in ("k.png", "o.png", "f.png", "d.png"))
    past = time.time() - 2 * 86400
    import os
    for item in (keep, old, dropped):
        os.utime(ia.path_for(item["id"]), (past, past))
    removed = ia.remove_unreferenced({keep["id"]}, min_age_seconds=86400)
    assert removed == 2
    assert ia.path_for(keep["id"]) and ia.path_for(fresh["id"])
    assert ia.path_for(old["id"]) is None and ia.path_for(dropped["id"]) is None
    assert ia.remove_unreferenced({keep["id"]}, min_age_seconds=86400, dropped={fresh["id"]}) == 1
    assert ia.path_for(fresh["id"]) is None and ia.path_for(keep["id"])

# ── administrative routes ────────────────────────────────────────────

@pytest.fixture
def api(tmp_path, monkeypatch):
    from db import init_db
    from server.routes.intents import register_routes
    init_db(tmp_path / "api.db")
    monkeypatch.setenv("WHATSBOT_INTENT_KEY_FILE", str(tmp_path / "key"))
    class Settings(dict):
        def save(self): pass
    handler = SimpleNamespace(api_key="x", _tool_executors={}, _tool_default_labels={}, _disabled_tools=set(),
                              intent_tool_metadata={})
    app = FastAPI()
    register_routes(app, SimpleNamespace(settings=Settings(), agent_handler=handler, intent_runtime=SimpleNamespace()))
    return TestClient(app)

def test_upload_save_preview_and_delete_through_api(api, files_dir):
    from db.repositories import intent_repo
    up = api.post("/api/intents/files", files={"file": ("Tabela de preços.pdf", PDF, "application/pdf")}).json()
    assert up["ok"] and up["data"]["name"] == "Tabela de preços" and up["data"]["kind"] == "document"
    photo = api.post("/api/intents/files", files={"file": ("menu.png", PNG, "image/png")}).json()["data"]
    body = dict(id="precos", name="Preços", description="Pede preços", action_type="text", enabled=True,
                allow_all_contacts=True, response_text="Envie [arquivo: Tabela de preços]",
                attachments=[up["data"], {**photo, "name": "Menu"}])
    assert api.post("/api/intents", json=body).json()["ok"]
    saved = intent_repo.get_intent("precos")["attachments"]
    assert [a["name"] for a in saved] == ["Tabela de preços", "Menu"]
    preview = api.get("/api/intents/files/" + photo["id"])
    assert preview.status_code == 200 and preview.content == PNG and preview.headers["content-type"] == "image/png"
    download = api.get("/api/intents/files/" + up["data"]["id"] + "?download=true")
    assert "attachment" in download.headers["content-disposition"] and download.headers["x-content-type-options"] == "nosniff"
    assert api.get("/api/intents/files/..%2F..%2Fapi.db").status_code == 404
    # Removing a file from the intention deletes it from disk at once.
    assert api.put("/api/intents/precos", json={"attachments": [{**photo, "name": "Menu"}],
                                                "response_text": "Envie [arquivo: Menu]"}).json()["ok"]
    assert ia.path_for(up["data"]["id"]) is None and ia.path_for(photo["id"])
    assert api.put("/api/intents/precos", json={"response_text": "Envie [arquivo: Sumiu]"}).status_code == 400
    assert api.delete("/api/intents/precos").json()["ok"]
    assert ia.path_for(photo["id"]) is None

def test_upload_limits(api, monkeypatch):
    monkeypatch.setattr(ia, "MAX_FILE_BYTES", 8)
    response = api.post("/api/intents/files", files={"file": ("x.pdf", PDF, "application/pdf")})
    assert response.status_code == 400 and "limite" in response.json()["error"]

# ── runtime: the executor chooses files by name ─────────────────────

class Repo:
    def __init__(self, intent):
        self.intents = [intent]; self.tasks = {}; self.ops = {}; self.audit = []; self.events = set()
    def reserve_classification(self, *a): return True
    def owner_epoch(self, phone, advance=False): return 0
    def list_intents(self): return self.intents
    def get_intent(self, id): return next((copy.deepcopy(i) for i in self.intents if i["id"] == id), None)
    def get_task(self, id): return copy.deepcopy(self.tasks.get(id))
    def active_task(self, phone):
        return next((self.get_task(i) for i, t in self.tasks.items()
                     if t["phone"] == phone and t["status"] in ["detected", "waiting_contact", "executing"]), None)
    def create_task(self, phone, intent_id, event_key, snapshot, timeout_seconds, expected_owner_epoch=None):
        id = str(len(self.tasks) + 1)
        self.tasks[id] = dict(id=id, phone=phone, intent_id=intent_id, payload=copy.deepcopy(snapshot),
                              status="detected", expires_at=0)
        return self.get_task(id)
    def transition(self, id, states, status, **fields):
        if self.tasks[id]["status"] not in states: return False
        self.tasks[id].update(status=status, **copy.deepcopy(fields)); return True
    def claim_event(self, key):
        if key in self.events: return False
        self.events.add(key); return True
    def claim_operation(self, id, key):
        if (id, key) in self.ops: return False
        self.ops[id, key] = {"status": "pending"}; return True
    def get_operation(self, id, key): return self.ops.get((id, key))
    def finish_operation(self, id, key, result): self.ops[id, key] = {"status": "completed", "result": result}
    def append_audit(self, *args): self.audit.append(args)

def make_runtime(plan, *, send_file=True):
    from agent.intent_classifier import Classification
    photos = ia.normalize([{**stored("a.png", PNG), "name": "Cardápio"}, {**stored("b.pdf", PDF), "name": "Contrato"}])
    intent = dict(id="menu", name="Menu", enabled=True, allow_all_contacts=True, tools=[], policy="automatic",
                  min_confidence=.9, action_type="text", response_text="Envie [arquivo: Cardápio] quando pedirem",
                  attachments=photos)
    repo = Repo(intent)
    sent, files = [], []
    async def send(phone, text): sent.append(text)
    async def send_one(phone, attachment): files.append(attachment["name"])
    classifier = SimpleNamespace(classify=AsyncMock(return_value=Classification(intent_id="menu", confidence=.99, actionable=True)))
    handler = SimpleNamespace(api_key="x", _tool_executors={}, _tool_originals={}, _disabled_tools=set(), intent_tool_metadata={})
    runtime = IntentRuntime({"intent_classifier": {"enabled": True}}, handler, send, repo=repo,
                            classifier=classifier, planner=plan, send_file=send_one if send_file else None)
    return runtime, repo, sent, files

@pytest.fixture
def api_key(monkeypatch):
    monkeypatch.setattr("agent.intent_runtime.get_api_key", lambda s: "x")

async def _run(runtime):
    await runtime.handle("5511999", "quero o cardápio", "evt-1")

def test_runtime_sends_only_the_named_file_after_the_text(api_key):
    async def plan(task, observations):
        return {"reply": "Segue o cardápio!", "files": ["cardapio"], "status": "completed"}
    runtime, repo, sent, files = make_runtime(plan)
    asyncio.run(_run(runtime))
    assert sent == ["Segue o cardápio!"] and files == ["Cardápio"]
    assert repo.tasks["1"]["status"] == "completed"
    assert "[Arquivos enviados: Cardápio]" in repo.tasks["1"]["payload"]["context"][-1]["text"]

def test_planner_prompt_lists_names_and_types_only(api_key, monkeypatch):
    """The real planner: the model sees file names/types, never ids or paths."""
    from agno.agent import Agent
    from agent import agno_engine
    captured = {}
    real_build = agno_engine.build_runner
    def build(handler, prompt, functions, model_config=None):
        captured["prompt"] = prompt
        return real_build(handler, prompt, functions, model_config=model_config)
    async def arun(self, message, **kwargs):
        return SimpleNamespace(messages=[], content=json.dumps({"reply": "ok", "status": "completed"}))
    monkeypatch.setattr(agno_engine, "build_runner", build)
    monkeypatch.setattr(Agent, "arun", arun)
    monkeypatch.setattr(agno_engine, "get_llm_session_id", lambda: "offline")
    runtime, repo, sent, files = make_runtime(None)
    runtime.planner = runtime._plan
    runtime.handler.model = "fake-model"
    asyncio.run(_run(runtime))
    prompt = captured["prompt"]
    assert '"attachments": [{"name": "Cardápio", "type": "Foto"}, {"name": "Contrato", "type": "Documento"}]' in prompt
    assert '"files"' in prompt
    for item in repo.intents[0]["attachments"]:
        assert item["id"] not in prompt and item["file_name"] not in prompt
    assert str(ia.files_dir()) not in prompt

def test_runtime_unknown_name_is_retried_and_never_sends_wrong_file(api_key):
    calls = []
    async def plan(task, observations):
        calls.append(observations[:])
        if len(calls) == 1:
            return {"reply": "Segue!", "files": ["Tabela"], "status": "completed"}
        return {"reply": "Segue!", "files": ["Contrato"], "status": "completed"}
    runtime, repo, sent, files = make_runtime(plan)
    asyncio.run(_run(runtime))
    assert calls[1][-1]["error"] == "files_not_available"
    assert calls[1][-1]["available_files"] == ["Cardápio", "Contrato"]
    assert sent == ["Segue!"] and files == ["Contrato"]

def test_runtime_without_files_and_removed_attachment(api_key):
    async def plan(task, observations): return {"reply": "Olá", "status": "completed"}
    runtime, repo, sent, files = make_runtime(plan)
    asyncio.run(_run(runtime))
    assert sent == ["Olá"] and files == []
    # A file removed from the intention after the task started is no longer offered.
    async def plan2(task, observations):
        names = [a["name"] for a in task["payload"]["intent"]["attachments"]]
        return {"reply": "x", "files": names, "status": "completed"}
    runtime, repo, sent, files = make_runtime(plan2)
    repo.intents[0]["attachments"] = repo.intents[0]["attachments"][1:]
    asyncio.run(_run(runtime))
    assert files == ["Contrato"]

def test_runtime_file_send_failure_marks_outcome_unknown(api_key):
    async def plan(task, observations): return {"reply": "Segue", "files": ["Cardápio"], "status": "completed"}
    runtime, repo, sent, files = make_runtime(plan)
    async def broken(phone, attachment): raise RuntimeError("intent_send_failed")
    runtime.send_file = broken
    asyncio.run(_run(runtime))
    task = repo.tasks["1"]
    assert sent == ["Segue"] and task["status"] == "paused" and task["payload"]["outcome_unknown"] is True

# ── webhook: the file really goes through gowa_client ────────────────

def test_webhook_sends_attachment_with_the_right_gowa_call(tmp_path, monkeypatch):
    from agent.memory import ContactMemory
    from db import init_db
    from db.repositories import intent_repo, message_repo, contact_repo
    from server.routes import webhook
    from server.state import AppState
    init_db(tmp_path / "hook.db")
    operator = tmp_path / "statics" / "operator"
    class Settings(dict):
        data_dir = tmp_path
    settings = Settings(auto_reply=False, default_ai_enabled=False, intent_classifier={"enabled": True},
                        response_delay_min=0, response_delay_max=0, split_messages=False)
    cache = {}
    def get_contact(phone):
        cache.setdefault(phone, ContactMemory(phone, default_ai_enabled=False))
        return cache[phone]
    handler = SimpleNamespace(_contacts=cache, _get_contact=get_contact, api_key="x", _tool_originals={},
                              _tool_executors={}, _disabled_tools=set())
    gowa = MagicMock()
    for name in ("send_image", "send_video", "send_audio", "send_file"):
        getattr(gowa, name).return_value = {"results": {"message_id": "wa-" + name}}
    deps = SimpleNamespace(settings=settings, agent_handler=handler, gowa_client=gowa,
                           ws_manager=SimpleNamespace(broadcast=AsyncMock()), state=AppState(),
                           statics_media_dir=tmp_path / "statics" / "media", statics_senditems_dir=operator)
    for name in ("emit_with_filter", "astart_execution", "aend_execution", "atrack_step"):
        monkeypatch.setattr(webhook, name, AsyncMock())
    webhook.register_routes(FastAPI(), deps)
    send_file = deps.intent_runtime.send_file
    phone = "5511988887777"
    intent_repo.save_intent(dict(id="menu", name="Menu", enabled=True, allow_all_contacts=True, action_type="text",
                                 response_text="x", policy="automatic"))
    task = intent_repo.create_task(phone, "menu", "evt", {"intent": {"id": "menu"}, "context": []}, 0)
    intent_repo.transition(task["id"], ["detected"], "executing")
    items = ia.normalize([{**stored("menu.png", PNG), "name": "Menu"}, {**stored("aula.mp4", b"v" * 9), "name": "Aula"},
                          {**stored("voz.ogg", b"a" * 9), "name": "Voz"}, {**stored("Contrato.pdf", PDF), "name": "Contrato"}])
    for item in items:
        asyncio.run(send_file(phone, item))
    assert gowa.send_image.call_args.args[0] == phone
    assert gowa.send_video.called and gowa.send_audio.called
    assert gowa.send_file.call_args.args[3] == "Contrato.pdf"
    copies = sorted(p.suffix for p in operator.iterdir())
    assert copies == [".mp4", ".ogg", ".pdf", ".png"]
    contact = contact_repo.get_by_phone(phone)
    from sqlalchemy import select
    from db.engine import get_engine
    from db.tables import messages
    with get_engine().connect() as conn:
        rows = [dict(r) for r in conn.execute(select(messages).where(messages.c.contact_id == contact["id"],
                                                                      messages.c.role == "assistant")
                                              .order_by(messages.c.id)).mappings()]
    assert [m["media_type"] for m in rows] == ["image", "video", "audio", "document"]
    assert all(m["media_path"].startswith("statics/operator/") for m in rows)
    assert rows[-1]["content"] == "[Documento enviado: Contrato.pdf]" and rows[-1]["media_name"] == "Contrato.pdf"
    # The private attachment folder is never what GOWA receives.
    assert str(ia.files_dir()) not in str(gowa.send_image.call_args)
    # GOWA refusing the media itself: the same file goes once as a document.
    from gowa.client import GOWASendError
    gowa.send_video.side_effect = GOWASendError("Erro da API do WhatsApp (HTTP 500): ffmpeg not installed", error_type="api")
    gowa.send_file.reset_mock()
    asyncio.run(send_file(phone, items[1]))
    assert gowa.send_file.call_args.args[3] == "aula.mp4"
    with get_engine().connect() as conn:
        last = conn.execute(select(messages).where(messages.c.contact_id == contact["id"])
                            .order_by(messages.c.id.desc())).mappings().first()
    assert last["media_type"] == "document" and last["content"] == "[Documento enviado: aula.mp4]"
    # A network failure is not retried as a document and the copy is removed.
    gowa.send_image.side_effect = GOWASendError("WhatsApp não está acessível.", error_type="network")
    gowa.send_file.reset_mock()
    before = set(operator.iterdir())
    with pytest.raises(RuntimeError, match="intent_send_failed"):
        asyncio.run(send_file(phone, items[0]))
    assert not gowa.send_file.called and set(operator.iterdir()) == before
    # A task that is no longer answering cannot send files.
    intent_repo.transition(task["id"], ["executing"], "completed")
    with pytest.raises(RuntimeError, match="intent_no_longer_active"):
        asyncio.run(send_file(phone, items[0]))
