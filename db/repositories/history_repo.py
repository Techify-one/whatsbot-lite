"""Account-bound import lease and silent history writes. Never call the live pipeline."""
from __future__ import annotations

import json
import time

from sqlalchemy import or_, select, update

from db.engine import get_engine
from db.repositories.contact_repo import _br_phone_variants
from db.tables import contacts, history_import as jobs, messages
from db.upsert import upsert_ignore

LEASE = 180  # longer than GOWA's 120s media timeout; fenced by run_id after takeover
ACTIVE = ('running', 'cancelling')


def snapshot(account: str) -> tuple[dict | None, bool, bool]:
    with get_engine().connect() as conn:
        row = conn.execute(select(jobs)).mappings().first()
        if not row:
            legacy = conn.execute(select(messages.c.id).limit(1)).first() is not None
            return None, legacy, False
        if row['account'] != account:
            return None, False, True
        result = json.loads(row['summary'])
        result['status'] = row['status']
        if row['status'] in ACTIVE and row['updated_at'] < time.time() - LEASE:
            result.update(status='interrupted', phase='done', message='Importação interrompida. Você pode repetir a operação.')
        return result, False, False


def claim(account: str, run: dict) -> bool:
    now = time.time()
    values = dict(run_id=run['run_id'], status='running', updated_at=now, summary=json.dumps(run))
    with get_engine().begin() as conn:
        if conn.scalar(upsert_ignore(jobs, dict(slot='history', account=account, **values), ['slot']).returning(jobs.c.run_id)):
            return True
        return bool(conn.execute(update(jobs).where(
            jobs.c.account == account,
            or_(jobs.c.status.not_in(ACTIVE), jobs.c.updated_at < now - LEASE),
        ).values(**values)).rowcount)


def checkpoint(run: dict) -> bool:
    allowed = ACTIVE if run['status'] in ('cancelled', 'interrupted', 'failed') else ('running',)
    with get_engine().begin() as conn:
        return bool(conn.execute(update(jobs).where(
            jobs.c.run_id == run['run_id'], jobs.c.status.in_(allowed),
        ).values(status=run['status'], summary=json.dumps(run), updated_at=time.time())).rowcount)


def cancel(account: str, run_id: str) -> bool:
    with get_engine().begin() as conn:
        return bool(conn.execute(update(jobs).where(
            jobs.c.run_id == run_id, jobs.c.account == account, jobs.c.status.in_(ACTIVE),
        ).values(status='cancelling')).rowcount)


def active(run_id: str) -> bool:
    with get_engine().connect() as conn:
        return conn.scalar(select(jobs.c.status).where(jobs.c.run_id == run_id)) == 'running'


def _first_live(contact_id: int):
    return (select(messages.c.id, messages.c.msg_id, messages.c.content, messages.c.ts,
                   messages.c.role, messages.c.media_type, messages.c.revoked)
            .where(messages.c.contact_id == contact_id, messages.c.history_account.is_(None),
                   messages.c.role.in_(['user', 'assistant']), messages.c.msg_id.is_not(None),
                   messages.c.msg_id != '')
            .order_by(messages.c.ts, messages.c.id).limit(1))


def boundary(phone: str) -> dict | None:
    with get_engine().connect() as conn:
        cid = conn.scalar(select(contacts.c.id).where(contacts.c.phone.in_(_br_phone_variants(phone))))
        first = conn.execute(_first_live(cid)).mappings().first() if cid else None
        return dict(first) if first else None


def store_page(run_id: str, account: str, contact: dict, boundary_id: int | None,
               rows: list[dict]) -> tuple[int, int, int]:
    """Only insert missing IDs. Abort if live traffic changed the verified boundary."""
    with get_engine().begin() as conn:
        # First statement is a write: SQLite serializes writers; Postgres locks the lease.
        if not conn.execute(update(jobs).where(jobs.c.run_id == run_id, jobs.c.status == 'running',
                                               jobs.c.account == account).values(updated_at=time.time())).rowcount:
            return 0, 0, len(rows)
        stmt = select(contacts.c.id).where(contacts.c.phone.in_(_br_phone_variants(contact['phone']))).with_for_update()
        cid = conn.scalar(stmt)
        if not cid:
            if boundary_id is not None:
                return 0, 0, len(rows)
            conn.execute(upsert_ignore(contacts, contact, ['phone']))
            cid = conn.scalar(stmt)
        if conn.scalar(_first_live(cid)) != boundary_id:
            return 0, 0, len(rows)
        ids = {m['msg_id'] for m in rows}
        known = set(conn.scalars(select(messages.c.msg_id).where(
            messages.c.contact_id == cid, messages.c.msg_id.in_(ids))))
        new = [dict(m, contact_id=cid, history_account=account) for m in rows if m['msg_id'] not in known]
        if new:
            conn.execute(messages.insert(), new)
        return len(new), len(known), 0


def candidates(account: str, start: float, end: float, kinds: list[str], after: int) -> list[dict]:
    with get_engine().connect() as conn:
        return [dict(row) for row in conn.execute(
            select(messages.c.id, messages.c.msg_id, messages.c.media_type, messages.c.media_state,
                   messages.c.media_path, messages.c.media_name, messages.c.role, messages.c.revoked,
                   messages.c.history_jid, messages.c.history_account, messages.c.history_size,
                   messages.c.contact_id, contacts.c.phone)
            .join(contacts, contacts.c.id == messages.c.contact_id)
            .where(messages.c.history_account == account, messages.c.ts >= start, messages.c.ts < end,
                   messages.c.id > after, messages.c.revoked == 0, messages.c.media_path.is_(None),
                   messages.c.media_state == 'discarded', messages.c.media_type.in_(kinds))
            .order_by(messages.c.id).limit(100)).mappings()]
