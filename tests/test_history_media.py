"""Recovering files of imported WhatsApp history (server/history_media.py).

Temporary SQLite and folders, fake GOWA: no network, no real data.

    python tests/test_history_media.py
"""

import asyncio
import os
import sys
import tempfile
import threading
import time
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

PROJECT_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PROJECT_ROOT))

TMP = Path(tempfile.mkdtemp(prefix="whatsbot_histmedia_"))
from db import init_db  # noqa: E402

init_db(TMP / "whatsbot.db")

from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from db.engine import get_engine  # noqa: E402
from db.repositories import contact_repo  # noqa: E402
from db.tables import messages  # noqa: E402
from gowa.client import GOWASendError  # noqa: E402
from server import file_manager as fm  # noqa: E402
from server import history_media as hm  # noqa: E402

passed = failed = 0


def check(name, cond, detail=""):
    global passed, failed
    if cond:
        passed += 1
        print(f"  OK {name}")
    else:
        failed += 1
        print(f"  FAIL {name}" + (f" -- {detail}" if detail else ""))


PDF = b"%PDF-1.4\n" + b"x" * 50
JPG = b"\xff\xd8\xff\xe0" + b"j" * 50
OGG = b"OggS" + b"o" * 50
ZIP = b"PK\x03\x04" + b"\x00\x01\x02" * 20
HTML = b"<html><script>alert(1)</script></html>"

MEDIA = TMP / "statics" / "media"
OPERATOR = TMP / "statics" / "operator"
MEDIA.mkdir(parents=True)
OPERATOR.mkdir(parents=True)


class FakeGowa:
    """Writes like GOWA's on-demand download: <phone>/<date>/<name> without extension."""

    def __init__(self):
        self.calls = []
        self.content = {}
        self.error = None
        self.path_override = None
        self.hook = None
        self.account = "5511900000000"

    def download_media(self, msg_id, phone):
        self.calls.append((msg_id, phone))
        if self.hook:
            self.hook(msg_id)
        if self.error:
            raise self.error
        if self.path_override:
            return {"file_path": self.path_override, "filename": "", "file_size": 0}
        folder = MEDIA / phone.split("@")[0] / "2026-12-16"
        folder.mkdir(parents=True, exist_ok=True)
        f = folder / f"{msg_id}-file"
        f.write_bytes(self.content.get(msg_id, JPG))
        return {"file_path": str(f.relative_to(TMP)), "filename": "", "file_size": f.stat().st_size}

    def history_account(self):
        return self.account


gowa = FakeGowa()
deps = SimpleNamespace(
    settings=SimpleNamespace(data_dir=TMP, get=lambda k, d=None: d),
    statics_media_dir=MEDIA, statics_senditems_dir=OPERATOR,
    gowa_client=gowa, file_manager=fm.FileManager(TMP),
    ws_manager=SimpleNamespace(broadcast=AsyncMock()), agent_handler=MagicMock(), state=MagicMock(),
)

ACCOUNT = "5511900000000"
contact = contact_repo.get_or_create("5511988887777")
group = contact_repo.get_or_create("120363000000000001@g.us")


def add(msg_id, media_type, *, role="user", cid=None, jid="5511988887777@s.whatsapp.net",
        account=ACCOUNT, state="discarded", revoked=0, size=None, name=None):
    with get_engine().begin() as conn:
        new_id = conn.execute(messages.insert().values(
            contact_id=cid or contact["id"], role=role, content=f"[{media_type}]", ts=time.time(),
            media_type=media_type, media_state=state, msg_id=msg_id, revoked=revoked,
            media_name=name, history_account=account, history_jid=jid, history_size=size,
            status="operator" if role == "assistant" else None,
        )).inserted_primary_key[0]
    return target(new_id)


def target(message_id):
    with get_engine().connect() as conn:
        return dict(conn.execute(messages.select().where(messages.c.id == message_id)).mappings().first())


def run(coro):
    return asyncio.run(coro)


account_checks = []


async def ok_account():
    account_checks.append(1)


def recover(t, check=ok_account):
    return run(hm.recover(deps, t, check))


def leftovers():
    """Files GOWA wrote under <phone>/<date>/ that nobody moved."""
    return [p for p in MEDIA.rglob("*") if p.is_file() and fm.PROTECTED_DIR not in p.parts
            and p.parent != MEDIA]


print("\n-- received image, then repeat --")
t = add("IMG1", "image")
saved = recover(t)
row = target(t["id"])
check("bytes returned", saved == len(JPG), saved)
check("row points at a loose file in statics/media", (row["media_path"] or "").startswith("statics/media/")
      and row["media_path"].count("/") == 2, row["media_path"])
check("state cleared", row["media_state"] is None)
check("file has the content's extension", row["media_path"].endswith(".jpg"))
check("GOWA got the phone, not the JID", gowa.calls[-1] == ("IMG1", "5511988887777"), gowa.calls)
check("check_account ran before and after", len(account_checks) == 2)
check("GOWA folders pruned", not leftovers(), leftovers())
calls = len(gowa.calls)
check("stale candidate is skipped (0)", recover(t) == 0)
check("no second download", len(gowa.calls) == calls)

print("\n-- documents: private folder, neutral extension --")
t = add("DOC1", "document", name="Contrato.pdf")
gowa.content["DOC1"] = PDF
recover(t)
p = target(t["id"])["media_path"]
check("received PDF -> statics/media/private/<random>.pdf",
      p.startswith("statics/media/private/") and p.endswith(".pdf") and "Contrato" not in p, p)
t = add("DOC2", "document", name="planilha.xlsx")
gowa.content["DOC2"] = ZIP
recover(t)
p = target(t["id"])["media_path"]
check("unknown bytes -> .bin", p.startswith("statics/media/private/") and p.endswith(".bin"), p)
t = add("DOC3", "document", role="assistant", name="index.html")
gowa.content["DOC3"] = HTML
recover(t)
p = target(t["id"])["media_path"]
check("sent document -> statics/operator/private/<random>.bin",
      p.startswith("statics/operator/private/") and p.endswith(".bin"), p)
t = add("DOC4", "document", name="foto.jpg")
gowa.content["DOC4"] = JPG
recover(t)
check("JPG sent as document keeps a verified .jpg in private",
      target(t["id"])["media_path"].startswith("statics/media/private/")
      and target(t["id"])["media_path"].endswith(".jpg"))

print("\n-- sent media and groups --")
t = add("OUT1", "audio", role="assistant")
gowa.content["OUT1"] = OGG
recover(t)
p = target(t["id"])["media_path"]
check("sent audio -> statics/operator/<random>.ogg",
      p.startswith("statics/operator/") and p.count("/") == 2 and p.endswith(".ogg"), p)
t = add("GRP1", "image", cid=group["id"], jid="120363000000000001@g.us")
recover(t)
check("group JID passed whole", gowa.calls[-1] == ("GRP1", "120363000000000001@g.us"))

print("\n-- not eligible: no GOWA call --")
calls = len(gowa.calls)
for label, kw in [
    ("removed in Arquivos", dict(state="removed")),
    ("revoked", dict(revoked=1)),
    ("live message (not imported)", dict(account=None)),
]:
    check(f"{label} -> 0", recover(add(f"NE{label[:3]}", "image", **kw)) == 0)
check("video -> 0", recover(add("NEVID", "video")) == 0)
check("sticker -> 0", recover(add("NESTK", "sticker")) == 0)
check("no download attempted", len(gowa.calls) == calls)

print("\n-- failures keep the text and leave no file --")
t = add("BAD1", "image")
gowa.content["BAD1"] = HTML
try:
    recover(t)
    check("HTML as image raises", False)
except hm.RecoverError as e:
    check("HTML as image raises invalid_content", e.reason == "invalid_content", e.reason)
check("row unchanged", target(t["id"])["media_state"] == "discarded" and not target(t["id"])["media_path"])
check("bad file deleted", not leftovers(), leftovers())

gowa.error = GOWASendError("gone", error_type="expired")
t = add("EXP1", "audio")
try:
    recover(t)
    check("expired raises", False)
except GOWASendError as e:
    check("expired propagates as GOWASendError", e.error_type == "expired")
gowa.error = None

for label, jid, msg_id in [("@lid chat", "123456@lid", "LID1"), ("bad id", None, "../app/logout")]:
    t = add(msg_id, "image", jid=jid or "5511988887777@s.whatsapp.net")
    try:
        recover(t)
        check(f"{label} raises", False)
    except hm.RecoverError as e:
        check(f"{label} raises {e.reason}", e.reason in ("unsupported_chat", "invalid_reference"))

gowa.path_override = "/etc/passwd"
try:
    recover(add("OUTSIDE", "image"))
    check("path outside root raises", False)
except hm.RecoverError as e:
    check("path outside root raises outside_root", e.reason == "outside_root")
gowa.path_override = None
check("outside file untouched", Path("/etc/passwd").exists())

try:
    recover(add("HUGE", "document", size=10 ** 18))
    check("too large raises", False)
except hm.RecoverError as e:
    check("too large raises too_large", e.reason == "too_large")


account_checks.clear()


async def flips():
    account_checks.append(1)
    if len(account_checks) == 2:
        raise RuntimeError("account changed")


t = add("ACC1", "image")
try:
    recover(t, flips)
    check("account change after download propagates", False)
except RuntimeError:
    check("account change after download propagates", True)
check("row unchanged after account change", not target(t["id"])["media_path"])
check("new file removed after account change", not list(MEDIA.glob("ACC1*")) and not leftovers())

# Removed in Arquivos while the download ran: attach refuses, file dropped.
t = add("RACE1", "image")


def mark_removed(_mid):
    with get_engine().begin() as conn:
        conn.execute(messages.update().where(messages.c.id == t["id"]).values(media_state="removed"))


gowa.hook = mark_removed
before = {p for p in MEDIA.iterdir() if p.is_file()}
check("removed meanwhile -> 0", recover(t) == 0)
gowa.hook = None
check("removed stays removed", target(t["id"])["media_state"] == "removed" and not target(t["id"])["media_path"])
check("its new file was deleted", {p for p in MEDIA.iterdir() if p.is_file()} == before)

print("\n-- cancel waits for the worker thread and cleans up --")
release = threading.Event()
gowa.hook = lambda mid: release.wait(5)


async def cancel_midway():
    task = asyncio.ensure_future(hm.recover(deps, add("CAN1", "image"), ok_account))
    await asyncio.sleep(0.2)
    task.cancel()
    await asyncio.sleep(0.1)
    check("lock still held while GOWA works", hm.download_lock(deps).locked())
    release.set()
    try:
        await task
    except asyncio.CancelledError:
        pass
    check("lock released after the thread ended", not hm.download_lock(deps).locked())


deps.media_download_lock = None  # fresh lock for this event loop
run(cancel_midway())
gowa.hook = None
check("cancelled download left no file", not leftovers() and not list(MEDIA.glob("CAN1*")))

print("\n-- /statics refuses private/, /api/files serves it --")
(MEDIA / "visible.jpg").write_bytes(JPG)
os.symlink(MEDIA / fm.PROTECTED_DIR, MEDIA / "alias")
app = FastAPI()
app.mount("/statics", hm.ProtectedStaticFiles(directory=str(TMP / "statics")), name="statics")
from server.routes import files as files_routes  # noqa: E402

files_routes.register_routes(app, deps)
client = TestClient(app)
pdf_path = next((MEDIA / fm.PROTECTED_DIR).glob("*.pdf"))
bin_path = next((MEDIA / fm.PROTECTED_DIR).glob("*.bin"))
check("public file still served", client.get("/statics/media/visible.jpg").status_code == 200)
for url in (f"/statics/media/private/{pdf_path.name}",
            f"/statics/media/x/../private/{pdf_path.name}",
            f"/statics/media/alias/{pdf_path.name}",
            f"/statics/operator/private/{next((OPERATOR / fm.PROTECTED_DIR).iterdir()).name}"):
    check(f"404 for {url.split('/', 3)[3][:30]}", client.get(url).status_code == 404)
os.unlink(MEDIA / "alias")

r = client.get(f"/api/files/{fm._encode_id('received', 'private/' + pdf_path.name)}/preview")
check("verified PDF previews inline",
      r.status_code == 200 and r.headers["content-type"] == "application/pdf"
      and r.headers["content-disposition"].startswith("inline"), r.headers)
check("download named after the sender", "Contrato.pdf" in r.headers["content-disposition"])
r = client.get(f"/api/files/{fm._encode_id('received', 'private/' + bin_path.name)}/preview")
check("unverified document is attachment + octet-stream + nosniff",
      r.headers["content-type"] == "application/octet-stream"
      and r.headers["content-disposition"].startswith("attachment")
      and r.headers["x-content-type-options"] == "nosniff", r.headers)
check("download keeps original name and extension", "planilha.xlsx" in r.headers["content-disposition"])

page = deps.file_manager.list_entries("received", name_resolver=files_routes._sender_names)
names = {i["name"] for i in page["items"]}
check("listing shows protected documents as loose files, no 'private' folder",
      "Contrato.pdf" in names and fm.PROTECTED_DIR not in names, names)
item = next(i for i in page["items"] if i["name"] == "Contrato.pdf")
check("listed document links back to its message", item.get("rel", "").startswith("private/"))

print("\n-- Baixar button on imported history --")
from server.routes import contacts as contacts_routes  # noqa: E402

app2 = FastAPI()
deps.media_download_lock = None
contacts_routes.register_routes(app2, deps)
c2 = TestClient(app2)
url = "/api/contacts/5511988887777/messages/{}/download-media"
add("MAN1", "document", name="Recibo.pdf")
gowa.content["MAN1"] = PDF
r = c2.post(url.format("MAN1")).json()
check("manual download of imported document goes private",
      r.get("ok") and r["data"]["media_path"].startswith("statics/media/private/"), r)
add("MAN2", "image")
gowa.account = "5511000000000"
r = c2.post(url.format("MAN2"))
check("other account connected -> 409, no download", r.status_code == 409 and gowa.calls[-1][0] != "MAN2")
gowa.account = ACCOUNT
add("MAN3", "image", role="assistant")
check("sent media still refused by the button", c2.post(url.format("MAN3")).status_code == 400)
add("LIVE1", "image", account=None, jid=None)
r = c2.post(url.format("LIVE1")).json()
check("live message keeps the old behaviour (media root, contact phone)",
      r.get("ok") and r["data"]["media_path"].count("/") == 2
      and gowa.calls[-1] == ("LIVE1", "5511988887777"), r)

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
