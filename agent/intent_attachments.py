"""Files an intention may send to the contact (photos, audio, video, documents).

The owner uploads files in the intention editor and gives each one a short
name. The instructions refer to files by that name, and the task executor
(``agent/intent_runtime.py``) answers with ``{"reply": ..., "files": [name]}``.
Only files of the SAME intention can be sent: the model never sees a path, an id
from another intention, or anything outside this folder.

Storage: ``storages/intent_files/<uuid><ext>``. It is outside ``statics/``, so the
files are never served by the open ``/statics`` mount (the panel streams them
through an authenticated route) and the Arquivos screen does not list or delete
them. The definition keeps only metadata: ``{id, name, kind, file_name, size}``.
"""
from __future__ import annotations

import logging
import os
import re
import unicodedata
import uuid
from pathlib import Path
from typing import Any

from config.settings import get_data_dir

logger = logging.getLogger(__name__)

MAX_FILES = 10
# Conservative caps: WhatsApp/GOWA refuse very large media.
MAX_FILE_BYTES = 50 * 1024 ** 2
MAX_IMAGE_BYTES = 16 * 1024 ** 2  # larger photos are delivered as a document
MAX_NAME_LEN = 60
KINDS = ("image", "video", "audio", "document")
KIND_LABELS = {"image": "Foto", "video": "Vídeo", "audio": "Áudio", "document": "Documento"}

_ID_RE = re.compile(r"^[0-9a-f]{32}\.[a-z0-9]{1,10}$")
_EXT_RE = re.compile(r"^\.[a-z0-9]{1,10}$")
# What GOWA accepts on /send/image and /send/video ("please use jpg/jpeg/png",
# "please use mp4/mkv/avi"). Anything else of that family goes as a document,
# which WhatsApp delivers unchanged.
_IMAGE_EXT = frozenset({".jpg", ".jpeg", ".png"})
_VIDEO_EXT = frozenset({".mp4", ".mkv", ".avi"})
_AUDIO_EXT = frozenset({".ogg", ".opus", ".oga", ".mp3", ".m4a", ".aac", ".wav", ".amr"})
#: Never stored with their own extension: a browser would render them as a page.
_ACTIVE_EXT = frozenset({".html", ".htm", ".xhtml", ".xht", ".shtml", ".svg", ".svgz", ".xml", ".xsl",
                         ".xslt", ".js", ".mjs", ".css", ".swf", ".hta", ".mht", ".mhtml"})
_NAME_FORBIDDEN = set('<>:"/\\|?*') | {chr(c) for c in range(32)} | {"\x7f"}

class AttachmentError(ValueError):
    """User-facing problem with an attachment (message in pt-BR)."""

def files_dir() -> Path:
    override = os.environ.get("WHATSBOT_INTENT_FILES_DIR")
    return Path(override) if override else get_data_dir() / "storages" / "intent_files"

def fold(value: Any) -> str:
    """Name comparison without accents, case or repeated spaces."""
    text = unicodedata.normalize("NFKD", str(value or ""))
    text = "".join(ch for ch in text if not unicodedata.combining(ch)).casefold()
    return " ".join(text.split())

def clean_display_name(raw: Any) -> str:
    """The short name the instructions use. Empty when nothing usable is left."""
    name = "".join(ch for ch in str(raw or "") if ch not in _NAME_FORBIDDEN)
    name = " ".join(name.split()).strip(" .")
    return name[:MAX_NAME_LEN].strip()

def clean_file_name(raw: Any) -> str:
    """Name the contact sees on a document: last path part, no forbidden chars."""
    name = str(raw or "").replace("\\", "/").rsplit("/", 1)[-1]
    name = "".join(ch for ch in name if ch not in _NAME_FORBIDDEN).strip().rstrip(" .")
    if len(name) > 120:
        stem, ext = os.path.splitext(name)
        name = stem[: 120 - len(ext[:16])] + ext[:16]
    return name

def name_from_file(file_name: str) -> str:
    """Default display name: the uploaded file name without its extension."""
    stem = os.path.splitext(clean_file_name(file_name))[0]
    return clean_display_name(stem.replace("_", " ").replace("-", " ")) or "arquivo"

def safe_extension(file_name: str) -> str:
    ext = os.path.splitext(str(file_name or ""))[1].lower()
    if not _EXT_RE.match(ext) or ext in _ACTIVE_EXT:
        return ".bin"
    return ext

def kind_for(file_name: str, mime: str | None = None, size: int = 0) -> str:
    """How the file is delivered on WhatsApp."""
    ext = os.path.splitext(str(file_name or ""))[1].lower()
    if ext in _IMAGE_EXT and size <= MAX_IMAGE_BYTES:
        return "image"
    if ext in _VIDEO_EXT:
        return "video"
    if ext in _AUDIO_EXT or (mime or "").startswith("audio/"):
        return "audio"
    return "document"

def unique_name(wanted: str, taken: set[str]) -> str:
    """``wanted``, or ``wanted 2``/``wanted 3``... when another file already uses it."""
    base = clean_display_name(wanted) or "arquivo"
    if fold(base) not in taken:
        return base
    for n in range(2, 1000):
        candidate = f"{base[: MAX_NAME_LEN - len(str(n)) - 1]} {n}"
        if fold(candidate) not in taken:
            return candidate
    return f"{base[:40]} {uuid.uuid4().hex[:6]}"

def path_for(file_id: Any) -> Path | None:
    """Disk path of a stored attachment; ``None`` for anything not shaped like one."""
    if not isinstance(file_id, str) or not _ID_RE.match(file_id):
        return None
    root = files_dir()
    path = root / file_id
    try:
        if path.is_symlink() or not path.is_file():
            return None
        if path.resolve().parent != root.resolve():
            return None
    except OSError:
        return None
    return path

def store(file_name: str, chunks: Any, *, mime: str | None = None) -> dict:
    """Write an uploaded file and return its metadata (not yet linked to an intention).

    ``chunks`` is an iterable of ``bytes``. The size cap is checked while writing,
    so a huge upload never lands on disk completely.
    """
    original = clean_file_name(file_name) or "arquivo"
    ext = safe_extension(original)
    file_id = uuid.uuid4().hex + ext
    root = files_dir()
    root.mkdir(parents=True, exist_ok=True)
    final = root / file_id
    tmp = root / (file_id + ".part")
    size = 0
    try:
        with open(tmp, "wb") as out:
            for chunk in chunks:
                size += len(chunk)
                if size > MAX_FILE_BYTES:
                    raise AttachmentError(f"O arquivo passa do limite de {MAX_FILE_BYTES // 1024 ** 2} MB.")
                out.write(chunk)
        if size == 0:
            raise AttachmentError("O arquivo está vazio.")
        os.replace(tmp, final)
    finally:
        try:
            tmp.unlink()
        except FileNotFoundError:
            pass
    if ext == ".bin" and original.lower().endswith(tuple(_ACTIVE_EXT)):
        original = os.path.splitext(original)[0] + ".bin"
    return {"id": file_id, "name": name_from_file(original), "kind": kind_for(original, mime, size),
            "file_name": original, "size": size}

def normalize(items: Any) -> list[dict]:
    """Validate the ``attachments`` list of a definition.

    Each item must point to a file that exists in the attachments folder. Names are
    required and unique (ignoring accents/case), because the instructions select
    files by name. ``kind``/``size`` are recomputed from the file, never trusted.
    """
    if items in (None, ""):
        return []
    if not isinstance(items, list):
        raise AttachmentError("Lista de arquivos inválida.")
    if len(items) > MAX_FILES:
        raise AttachmentError(f"Uma intenção pode ter até {MAX_FILES} arquivos.")
    out: list[dict] = []
    names: set[str] = set()
    ids: set[str] = set()
    for item in items:
        if not isinstance(item, dict):
            raise AttachmentError("Arquivo anexado inválido.")
        file_id = item.get("id")
        path = path_for(file_id)
        if path is None:
            raise AttachmentError("Um dos arquivos anexados não existe mais. Envie-o de novo.")
        if file_id in ids:
            raise AttachmentError("O mesmo arquivo foi anexado duas vezes.")
        name = clean_display_name(item.get("name"))
        if not name:
            raise AttachmentError("Dê um nome a cada arquivo anexado.")
        if fold(name) in names:
            raise AttachmentError(f"Há dois arquivos com o nome “{name}”. Use nomes diferentes.")
        file_name = clean_file_name(item.get("file_name")) or ("arquivo" + path.suffix)
        ids.add(file_id)
        names.add(fold(name))
        size = path.stat().st_size
        out.append({"id": file_id, "name": name, "kind": kind_for(file_name, None, size),
                    "file_name": file_name, "size": size})
    return out

#: Bracket reference from the first version of the editor: ``[arquivo: Cardápio]``.
#: The editor now writes ``@Cardápio``; an ``@word`` that matches no file is only a
#: warning in the editor (it may be a handle such as ``@empresa``), never an error.
_CITE_RE = re.compile(r"\[\s*arquivo\s*:\s*([^\]\n]{1,80}?)\s*\]", re.IGNORECASE)

def cited_names(text: Any) -> list[str]:
    """Names referenced as ``[arquivo: nome]`` (free-text mentions also work, unchecked)."""
    seen: dict[str, str] = {}
    for match in _CITE_RE.finditer(str(text or "")):
        name = clean_display_name(match.group(1))
        if name:
            seen.setdefault(fold(name), name)
    return list(seen.values())

def for_prompt(items: list[dict]) -> list[dict]:
    """What the task executor sees: names and types only."""
    return [{"name": a["name"], "type": KIND_LABELS.get(a.get("kind"), "Documento")} for a in items or []]

def resolve(items: list[dict], requested: Any) -> list[dict]:
    """Map the names the model asked for to this intention's attachments.

    Raises :class:`AttachmentError` for a name that is not attached, so a typo
    never silently sends nothing (the task is transferred to a person instead).
    """
    if requested in (None, "", []):
        return []
    if isinstance(requested, str):
        requested = [requested]
    if not isinstance(requested, list) or len(requested) > MAX_FILES:
        raise AttachmentError("invalid_files")
    by_name = {fold(a["name"]): a for a in items or []}
    chosen: list[dict] = []
    for raw in requested:
        attachment = by_name.get(fold(raw if isinstance(raw, str) else ""))
        if attachment is None:
            raise AttachmentError("unknown_file")
        if attachment not in chosen:
            chosen.append(attachment)
    return chosen

def referenced_ids(definitions: Any) -> set[str]:
    ids: set[str] = set()
    for definition in definitions or []:
        for item in (definition or {}).get("attachments") or []:
            if isinstance(item, dict) and isinstance(item.get("id"), str):
                ids.add(item["id"])
    return ids

def remove_unreferenced(keep: set[str], *, min_age_seconds: float = 0,
                        dropped: set[str] | None = None) -> int:
    """Delete stored files no intention or running task uses any more.

    ``min_age_seconds`` protects uploads made by an editor that is still open
    (uploaded, not saved yet). ``dropped`` are ids an edit or delete just let go
    of: they are removed at once (when nothing else keeps them).
    """
    dropped = dropped or set()
    import time
    root = files_dir()
    if not root.is_dir():
        return 0
    removed = 0
    now = time.time()
    for entry in root.iterdir():
        try:
            if entry.is_symlink() or not entry.is_file():
                continue
            name = entry.name
            if name.endswith(".part"):
                if now - entry.stat().st_mtime > 3600:
                    entry.unlink()
                continue
            if not _ID_RE.match(name) or name in keep:
                continue
            if name not in dropped and min_age_seconds and now - entry.stat().st_mtime < min_age_seconds:
                continue
            entry.unlink()
            removed += 1
        except OSError as exc:
            logger.warning("[Intents] could not remove an unused attachment: %s", exc)
    if removed:
        logger.info("[Intents] removed %d unused attachment(s)", removed)
    return removed
