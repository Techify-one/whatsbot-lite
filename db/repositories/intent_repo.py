"""Atomic, installation-local intent persistence (SQLite/PostgreSQL)."""
from typing import Any
import json
import time
import uuid
from sqlalchemy import select, insert, update, delete
from sqlalchemy.exc import IntegrityError
from db.engine import get_engine
from db.tables import intents, intent_tasks, intent_events, intent_operations, intent_audit
from db.upsert import upsert

TERMINAL = {"completed", "cancelled", "expired", "transferred", "failed"}
RESPONDING = {"executing", "waiting_contact"}


def ai_state(task: dict | None) -> dict:
    """Derived task state, independent of the permanent contact AI preference."""
    pending = bool(task and task['status'] not in TERMINAL and (task['expires_at'] == 0 or task['expires_at'] > time.time()))
    return {
        'intent_ai_active': bool(pending and task['status'] in RESPONDING),
        'intent_ai_name': task['payload'].get('intent', {}).get('name') if pending else None,
        'intent_ai_task_id': task['id'] if pending else None,
        'intent_ai_status': task['status'] if pending else None,
    }


def contact_ai_states() -> dict[str, dict]:
    """Batch lookup for contact lists; no per-contact task queries."""
    with get_engine().connect() as conn:
        rows = conn.execute(select(intent_tasks).where(intent_tasks.c.active_slot.is_not(None))).mappings()
        return {row['phone']: ai_state(_task(row)) for row in rows}


def _transition_notice(conn: Any, before: dict, after: dict) -> dict | None:
    """Write the private notice in the SAME transaction as the task transition."""
    from db.tables import contacts, messages
    was_active = before['status'] in RESPONDING
    is_active = after['status'] in RESPONDING
    if was_active == is_active:
        return None
    contact_id = conn.execute(select(contacts.c.id).where(contacts.c.phone == after['phone'])).scalar_one_or_none()
    if contact_id is None:
        return None
    name = after['payload'].get('intent', {}).get('name') or 'Tarefa'
    if is_active:
        content = f'Intenção detectada: “{name}”. IA ativada automaticamente para esta tarefa.'
    else:
        reason = {'completed': 'concluída', 'cancelled': 'cancelada', 'failed': 'falhou',
                  'transferred': 'transferida para atendimento humano', 'expired': 'expirada',
                  'paused': 'pausada', 'waiting_owner': 'aguardando sua aprovação'}.get(after['status'], 'encerrada')
        content = f'IA desativada automaticamente: tarefa “{name}” {reason}.'
    message = dict(contact_id=contact_id, role='system_notice', content=content, ts=time.time())
    result = conn.execute(insert(messages).values(**message))
    message.pop('contact_id')
    message['_id'] = result.inserted_primary_key[0]
    return message


def _sync_contact_ai(conn: Any, before: dict, after: dict) -> None:
    """The contact AI has only two states: a task switches it on and, when it stops
    answering, switches it back off (only if the task is the one that turned it on).

    Runs inside the same transaction as the task transition. The marker lives in the
    task payload (``ai_restore``) so a restart or a stale payload copy cannot lose it.
    """
    from db.tables import contacts
    was_active = before['status'] in RESPONDING
    is_active = after['status'] in RESPONDING
    if was_active == is_active:
        return
    phone = after['phone']
    now = time.time()
    payload = dict(after['payload'])
    if is_active:
        current = conn.execute(select(contacts.c.ai_enabled).where(contacts.c.phone == phone)).scalar_one_or_none()
        if current is None or current:
            return
        conn.execute(update(contacts).where(contacts.c.phone == phone).values(
            ai_enabled=1, ai_disabled_at=None, updated_at=now))
        payload['ai_restore'] = True
    else:
        if not before['payload'].get('ai_restore') and not payload.get('ai_restore'):
            return
        conn.execute(update(contacts).where(contacts.c.phone == phone).values(
            ai_enabled=0, ai_disabled_at=now, updated_at=now))
        payload.pop('ai_restore', None)
    conn.execute(update(intent_tasks).where(intent_tasks.c.id == after['id']).values(payload=json.dumps(payload)))
    after['payload'] = payload

def _publish_state(task: dict, notice: dict | None = None) -> None:
    # Notifications must never make an already committed transition seem failed.
    try:
        from plugins.context import broadcast
        from db.tables import contacts
        with get_engine().connect() as conn:
            enabled = conn.execute(select(contacts.c.ai_enabled).where(contacts.c.phone == task['phone'])).scalar_one_or_none()
        broadcast('contact_ai_toggled', {'phone': task['phone'], 'ai_enabled': bool(enabled), **ai_state(task)})
        if notice:
            broadcast('new_message', {'phone': task['phone'], 'message': notice})
    except Exception:
        import logging
        logging.getLogger(__name__).warning('Could not publish intent state notification')

def _task(row: Any) -> Any:
    if row is None:
        return None
    result = dict(row)
    result["payload"] = json.loads(result["payload"])
    return result

def list_intents() -> list[dict]:
    with get_engine().connect() as conn:
        return [json.loads(r.definition) for r in conn.execute(select(intents))]

def get_intent(id: str) -> dict | None:
    with get_engine().connect() as conn:
        raw = conn.execute(select(intents.c.definition).where(intents.c.id == id)).scalar_one_or_none()
        return json.loads(raw) if raw else None

def save_intent(definition: dict) -> dict:
    values = {"id": definition["id"], "definition": json.dumps(definition), "updated_at": time.time()}
    with get_engine().begin() as conn:
        conn.execute(upsert(intents, values, conflict_cols=["id"], update_cols=["definition", "updated_at"]))
    return definition

def delete_intent(id: str) -> None:
    with get_engine().begin() as conn:
        conn.execute(delete(intents).where(intents.c.id == id))
        rows = conn.execute(select(intent_tasks).where(intent_tasks.c.intent_id == id, intent_tasks.c.active_slot.is_not(None))).mappings().all()
    for row in rows:
        target = 'paused' if json.loads(row['payload']).get('outcome_unknown') else 'cancelled'
        transition(row['id'], [row['status']], target)

def active_task(phone: str) -> dict | None:
    with get_engine().connect() as conn:
        return _task(conn.execute(select(intent_tasks).where(intent_tasks.c.active_slot == phone)).mappings().first())

def get_task(id: str) -> dict | None:
    with get_engine().connect() as conn:
        return _task(conn.execute(select(intent_tasks).where(intent_tasks.c.id == id)).mappings().first())

def create_task(phone: str, intent_id: Any, event_key: str, snapshot: Any, timeout_seconds: int, expected_owner_epoch: Any=None) -> dict | None:
    now = time.time()
    row = dict(id=str(uuid.uuid4()), phone=phone, active_slot=phone, intent_id=intent_id,
               status="detected", payload=json.dumps(snapshot), created_at=now, updated_at=now,
               expires_at=now + timeout_seconds if timeout_seconds != 0 else 0)
    try:
        with get_engine().begin() as conn:
            if expected_owner_epoch is not None:
                from db.tables import intent_limits
                checked=conn.execute(update(intent_limits).where(intent_limits.c.key=="owner:"+phone,
                    intent_limits.c.used==expected_owner_epoch).values(used=intent_limits.c.used))
                if not checked.rowcount: return None
            conn.execute(insert(intent_tasks).values(**row))
    except IntegrityError:
        return None
    return _task(row)

def transition(id: str, expected_states: Any, status: Any, **fields: Any) -> bool:
    # Capture only the Python call site, never stack locals or exception bodies.
    import sys
    caller = sys._getframe(1)
    source = f"{caller.f_globals.get('__name__', 'unknown')}.{caller.f_code.co_name}"
    reason = fields.pop('reason', None)
    del caller
    allowed = {k: v for k, v in fields.items() if k in {"payload", "expires_at"}}
    if "payload" in allowed:
        allowed["payload"] = json.dumps(allowed["payload"])
    allowed.update(status=status, updated_at=time.time())
    if status in TERMINAL:
        allowed["active_slot"] = None
    with get_engine().begin() as conn:
        row = conn.execute(select(intent_tasks).where(intent_tasks.c.id == id).with_for_update()).mappings().first()
        if row is None or row['status'] not in expected_states:
            return False
        before = _task(row)
        if 'payload' in allowed and before['payload'].get('ai_restore'):
            carried = json.loads(allowed['payload'])
            carried.setdefault('ai_restore', True)
            allowed['payload'] = json.dumps(carried)
        result = conn.execute(update(intent_tasks).where(
            intent_tasks.c.id == id, intent_tasks.c.status == before['status']
        ).values(**allowed))
        if not result.rowcount:
            return False
        after = {**before, **allowed, 'payload': json.loads(allowed['payload']) if 'payload' in allowed else before['payload']}
        _sync_contact_ai(conn, before, after)
        notice = _transition_notice(conn, before, after)
        if before['status'] != after['status']:
            conn.execute(insert(intent_audit).values(task_id=id, event='state_transition',
                details=json.dumps({'from': before['status'], 'to': after['status'],
                    'source': source, 'reason': reason or 'state_changed'}, ensure_ascii=False),
                created_at=time.time()))
    if before['status'] != after['status']:
        _publish_state(after, notice)
    return True

def claim_event(key: str) -> bool:
    try:
        with get_engine().begin() as conn:
            conn.execute(insert(intent_events).values(key=key, created_at=time.time()))
        return True
    except IntegrityError:
        return False

def append_audit(task_id: str, event: str, details: dict) -> None:
    # Callers supply decisions/metrics, never prompts, API keys or raw tool arguments.
    with get_engine().begin() as conn:
        conn.execute(insert(intent_audit).values(task_id=task_id or "", event=event,
                     details=json.dumps(details, ensure_ascii=False), created_at=time.time()))

def list_tasks(limit: int=100) -> list[dict]:
    with get_engine().connect() as conn:
        return [_task(r) for r in conn.execute(select(intent_tasks).order_by(intent_tasks.c.created_at.desc()).limit(limit)).mappings()]

def list_audit(task_id: str, limit: int=200) -> list[dict]:
    with get_engine().connect() as conn:
        return [dict(r, details=json.loads(r["details"])) for r in conn.execute(select(intent_audit).where(intent_audit.c.task_id == (task_id or "")).order_by(intent_audit.c.id.desc()).limit(limit)).mappings()]

def claim_operation(task_id: str, key: str) -> bool:
    try:
        with get_engine().begin() as conn:
            conn.execute(insert(intent_operations).values(task_id=task_id,key=key,status="pending",created_at=time.time()))
        return True
    except IntegrityError:
        return False

def finish_operation(task_id: str, key: str, result: Any) -> None:
    with get_engine().begin() as conn:
        conn.execute(update(intent_operations).where(intent_operations.c.task_id==task_id,intent_operations.c.key==key).values(status="completed",result=json.dumps(result)))

def get_operation(task_id: str,key: str) -> dict | None:
    with get_engine().connect() as conn:
        row=conn.execute(select(intent_operations).where(intent_operations.c.task_id==task_id,intent_operations.c.key==key)).mappings().first()
        if not row: return None
        return dict(row, result=json.loads(row["result"]) if row["result"] else None)
operation_result = get_operation

def recover_stale(*, expire_only: bool=False) -> None:
    now=time.time()
    notifications = []
    with get_engine().begin() as conn:
        rows=conn.execute(select(intent_tasks).where(intent_tasks.c.active_slot.is_not(None))).mappings().all()
        for row in rows:
            payload=json.loads(row["payload"])
            if expire_only and (payload.get("outcome_unknown") or row["expires_at"] == 0 or row["expires_at"]>now):
                continue
            if payload.get("outcome_unknown"):
                fields={"status":"paused", "updated_at":now}
            elif row["expires_at"] > 0 and row["expires_at"]<=now:
                fields={"status":"expired","active_slot":None,"updated_at":now}
            elif row["status"] in {"executing","validating","detected"}:
                fields={"status":"paused","updated_at":now}
            else: continue
            before = _task(row)
            changed = conn.execute(update(intent_tasks).where(intent_tasks.c.id==row["id"],intent_tasks.c.payload==row["payload"],intent_tasks.c.status==row["status"]).values(**fields))
            if changed.rowcount:
                after = {**before, **fields}
                _sync_contact_ai(conn, before, after)
                notice = _transition_notice(conn, before, after)
                conn.execute(insert(intent_audit).values(task_id=after['id'], event='state_transition',
                    details=json.dumps({'from':before['status'], 'to':after['status'],
                        'source':'intent_repo.recover_stale',
                        'reason':'deadline_expired' if after['status']=='expired' else 'restart_recovery'}),
                    created_at=time.time()))
                notifications.append((after, notice))
    for task, notice in notifications:
        _publish_state(task, notice)


def reserve_classification(max_per_minute: int, daily_budget_usd: float, reservation_usd: float=0.01) -> bool:
    """Atomic conservative estimated-cost reservation; survives restart/workers.

    Reservations are not refunded after provider errors or unknown outcomes.
    This is an application estimate, not the provider's billing hard limit.
    """
    from db.tables import intent_limits
    from sqlalchemy.exc import IntegrityError
    now=time.time()
    keys=[("minute:"+str(int(now//60)),1.0,float(max_per_minute)),
          ("day:"+time.strftime("%Y-%m-%d",time.gmtime(now)),reservation_usd,float(daily_budget_usd))]
    # Initialize counters without overwriting an existing reservation.
    for key,_,_ in keys:
        try:
            with get_engine().begin() as conn:
                conn.execute(insert(intent_limits).values(key=key,used=0))
        except IntegrityError:
            pass
    class Limited(Exception): pass
    try:
        with get_engine().begin() as conn:
            for key,amount,limit in keys:
                result=conn.execute(update(intent_limits).where(intent_limits.c.key==key,
                    intent_limits.c.used+amount<=limit+1e-10).values(used=intent_limits.c.used+amount))
                if not result.rowcount: raise Limited()
        return True
    except Limited:
        return False


def owner_epoch(phone: str, advance: bool=False) -> float:
    from db.tables import intent_limits
    key="owner:"+phone
    try:
        with get_engine().begin() as conn:
            conn.execute(insert(intent_limits).values(key=key,used=0))
    except IntegrityError: pass
    with get_engine().begin() as conn:
        if advance:
            conn.execute(update(intent_limits).where(intent_limits.c.key==key).values(used=intent_limits.c.used+1))
        return conn.execute(select(intent_limits.c.used).where(intent_limits.c.key==key)).scalar_one()
