"""Durable temporary AI state through real webhook/runtime/repositories, offline."""
import asyncio
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import FastAPI

from agent.intent_classifier import Classification
from agent.intent_schema import IntentDefinition
from agent.memory import ContactMemory
from db import init_db
from db.repositories import contact_repo, intent_repo, message_repo
from server.routes import contacts, webhook
from server.state import AppState


@pytest.fixture
def env(tmp_path, monkeypatch):
    init_db(tmp_path / 'isolated.db')
    class Settings(dict):
        data_dir = tmp_path
    settings = Settings(auto_reply=False, default_ai_enabled=False, openrouter_api_key='offline',
                        intent_classifier={'enabled': True}, message_batch_delay=0,
                        response_delay_min=0, response_delay_max=0, split_messages=False)
    cache = {}
    def get_contact(phone):
        if phone not in cache:
            cache[phone] = ContactMemory(phone, default_ai_enabled=False)
        return cache[phone]
    def save(phone, text, **kwargs):
        return get_contact(phone).add_message('assistant', text, **kwargs)
    handler = SimpleNamespace(_contacts=cache, _get_contact=get_contact, api_key='offline',
                              model='offline-model', _tool_originals={}, _tool_executors={},
                              _disabled_tools=set(), save_assistant_message=save)
    gowa = MagicMock()
    gowa.is_chat_archived.return_value = False
    serial = iter(range(100))
    gowa.send_message.side_effect = lambda *args: {'results': {'message_id': f'out-{next(serial)}'}}
    ws = SimpleNamespace(broadcast=AsyncMock())
    state = AppState()
    deps = SimpleNamespace(settings=settings, agent_handler=handler, gowa_client=gowa,
                           ws_manager=ws, state=state, statics_media_dir=tmp_path, statics_senditems_dir=tmp_path)
    app = FastAPI()
    webhook.register_routes(app, deps)
    contacts.register_routes(app, deps)
    endpoint = next(r.endpoint for r in app.routes if r.path == '/api/webhook')
    list_endpoint = next(r.endpoint for r in app.routes if r.path == '/api/contacts')
    detail_endpoint = next(r.endpoint for r in app.routes if r.path == '/api/contacts/{phone}')
    for name in ('emit_with_filter', 'astart_execution', 'aend_execution', 'atrack_step'):
        monkeypatch.setattr(webhook, name, AsyncMock())
    async def passthrough(name, value, extras):
        return value
    monkeypatch.setattr(webhook, 'apply_filter', passthrough)
    monkeypatch.setattr(webhook, 'prune_executions', MagicMock())
    events = []
    monkeypatch.setattr('plugins.context.broadcast', lambda event, data: events.append((event, data)))
    definition = IntentDefinition(id='meeting', name='Agendamento', description='Agendar', enabled=True,
                                  allow_all_contacts=True, policy='automatic', action_type='text',
                                  response_text='Colete o horário e confirme.', instructions='LEGACY_CONTRADICTION').model_dump()
    intent_repo.save_intent(definition)
    classifier = SimpleNamespace(classify=AsyncMock(return_value=Classification(intent_id='meeting', confidence=.99, actionable=True)))
    deps.intent_runtime.classifier = classifier
    # Exercise the actual AGNO builder; only the network call is replaced.
    from agno.agent import Agent
    async def arun(self, message, **kwargs):
        assert 'LEGACY_CONTRADICTION' not in str(self.system_message)
        data = json.loads(message)
        last = data['conversation'][-1]
        text = last.get('text', last.get('content', ''))
        output = {'reply': 'Qual e-mail?', 'status': 'waiting_contact'}
        if '@' in text:
            output = {'reply': 'Qual horário?', 'status': 'waiting_contact'}
        if '15h' in text:
            output = {'reply': 'Confirmado para 15h.', 'status': 'completed'}
        return SimpleNamespace(messages=[], content=json.dumps(output))
    monkeypatch.setattr(Agent, 'arun', arun)
    monkeypatch.setattr('agent.agno_engine.get_llm_session_id', lambda: 'offline')
    phone = '556299041238'
    async def receive(text, id, own=False):
        result = await endpoint({'event': 'message', 'payload': {
            'from': phone+'@s.whatsapp.net', 'chat_id': phone+'@s.whatsapp.net',
            'id': id, 'body': text, 'is_from_me': own}})
        await asyncio.gather(*list(state.processing_tasks.values()))
        return result
    return SimpleNamespace(**locals())


def test_complete_echo_replay_and_post_completion_silence(env):
    async def run():
        await env.receive('Quero agendar', 'in-1')
        task = intent_repo.active_task(env.phone)
        assert task['status'] == 'waiting_contact'
        assert contact_repo.get_full_contact(env.phone)['intent_ai_active'] is True
        api_list = await env.list_endpoint(q='', archived=False)
        assert api_list['data'][0]['intent_ai_task_id'] == task['id']
        detail = await env.detail_endpoint(env.phone, mark_read=False, limit=None, around=None)
        assert detail['data']['intent_ai_name'] == 'Agendamento'
        # Erased/consumed TTL map, changed body, and process-memory dedup loss.
        env.state.recently_sent.clear()
        for _ in range(2):
            env.state.processed_messages.clear()
            response = await env.receive('wire text normalized differently', 'out-0', True)
            assert response['data']['status'] == 'echo'
            assert intent_repo.get_task(task['id'])['status'] == 'waiting_contact'
        # The real background expiry tick must not terminate timeout_seconds=0.
        intent_repo.recover_stale(expire_only=True)
        assert intent_repo.active_task(env.phone)['id'] == task['id']
        await env.receive('teste@example.invalid', 'in-email')
        intent_repo.recover_stale(expire_only=True)
        assert intent_repo.active_task(env.phone)['id'] == task['id']
        assert env.classifier.classify.await_count == 1
        await env.receive('Pode ser 15h', 'in-2')
        assert intent_repo.get_task(task['id'])['status'] == 'completed'
        assert intent_repo.active_task(env.phone) is None
        assert not contact_repo.get_full_contact(env.phone)['intent_ai_active']
        env.classifier.classify.return_value = Classification(actionable=False)
        await env.receive('Obrigado', 'in-3')
        assert env.gowa.send_message.call_count == 3
        assert len(intent_repo.list_tasks()) == 1
        data = contact_repo.get_full_contact(env.phone)
        assert data['ai_enabled'] is False
        notes = [m for m in message_repo.get_all(data['id']) if m['role'] == 'system_notice']
        assert len(notes) == 2
        assert not any(m['role'] == 'system_notice' for m in message_repo.get_context(data['id'], 50))
        ws_notes = [d for event, d in env.events if event == 'new_message']
        assert len(ws_notes) == 2
        states = [d for event, d in env.events if event == 'contact_ai_toggled']
        assert states[0]['intent_ai_active'] is True
        assert states[-1]['intent_ai_active'] is False
        assert states[-1]['intent_ai_task_id'] is None
        # Two states only: the task switches the contact AI on, and back off when done.
        assert states[0]['ai_enabled'] is True
        assert states[-1]['ai_enabled'] is False
        assert not any(a['event'] == 'human_takeover' for a in intent_repo.list_audit(task['id']))
    asyncio.run(run())


def test_real_human_same_body_still_transfers(env):
    async def run():
        await env.receive('Quero agendar', 'in-1')
        task = intent_repo.active_task(env.phone)
        # Same text as bot, different identity: never suppress genuine takeover.
        result = await env.receive('Qual e-mail?', 'human-id', True)
        assert result['data']['status'] == 'synced'
        assert intent_repo.get_task(task['id'])['status'] == 'transferred'
        assert not contact_repo.get_full_contact(env.phone)['intent_ai_active']
        assert env.gowa.send_message.call_count == 1
        assert sum(m['role'] == 'system_notice' for m in env.get_contact(env.phone).messages) == 2
    asyncio.run(run())


@pytest.mark.parametrize('target', ['cancelled', 'failed', 'transferred', 'paused', 'waiting_owner', 'expired'])
def test_exit_transitions_are_atomic_idempotent_and_leave_preference(env, target):
    contact = env.get_contact(env.phone)
    task = intent_repo.create_task(env.phone, 'meeting', 'event', {'intent': env.definition}, 0)
    intent_repo.transition(task['id'], ['detected'], 'executing')
    intent_repo.transition(task['id'], ['executing'], 'waiting_contact')
    intent_repo.transition(task['id'], ['waiting_contact'], target)
    intent_repo.transition(task['id'], ['waiting_contact'], target)
    assert contact_repo.get_full_contact(env.phone)['intent_ai_active'] is False
    assert contact_repo.get_full_contact(env.phone)['ai_enabled'] is False
    assert sum(m['role'] == 'system_notice' for m in contact.messages) == 2
    assert contact_repo.get_by_phone(env.phone)['unread_count'] == 0


def test_echo_arrives_before_rest_send_returns(env):
    async def run():
        loop = asyncio.get_running_loop()
        echoes = []
        async def early_echo():
            return await env.endpoint({'event': 'message', 'payload': {
                'from': env.phone+'@s.whatsapp.net', 'chat_id': env.phone+'@s.whatsapp.net',
                'id': 'early-out', 'body': 'Different normalized body', 'is_from_me': True}})
        def send(*args):
            echoes.append(asyncio.run_coroutine_threadsafe(early_echo(), loop))
            return {'results': {'message_id': 'early-out'}}
        env.gowa.send_message.side_effect = send
        await env.receive('Quero agendar', 'in-early')
        assert (await asyncio.wrap_future(echoes[0]))['data']['status'] == 'echo'
        assert intent_repo.active_task(env.phone)['status'] == 'waiting_contact'
    asyncio.run(run())


def test_actual_background_expiry_tick_keeps_unlimited_task(env):
    """Execute the server lifespan's actual nested loop, not a rewritten copy."""
    import ast
    import threading
    from pathlib import Path
    source = Path(__file__).resolve().parents[1] / 'server' / 'app.py'
    tree = ast.parse(source.read_text())
    function = next(node for node in ast.walk(tree)
                    if isinstance(node, ast.AsyncFunctionDef) and node.name == 'expire_intents')
    namespace = {'asyncio': asyncio, 'state': SimpleNamespace(stop_event=threading.Event())}
    module = ast.fix_missing_locations(ast.Module(body=[function], type_ignores=[]))
    exec(compile(module, str(source), 'exec'), namespace)

    async def run():
        await env.receive('Quero agendar', 'background-start')
        task = intent_repo.active_task(env.phone)
        real_sleep = asyncio.sleep

        async def stop_after_tick(seconds):
            namespace['state'].stop_event.set()
            await real_sleep(0)

        with __import__('unittest.mock', fromlist=['patch']).patch('asyncio.sleep', stop_after_tick):
            await namespace['expire_intents']()
        assert intent_repo.active_task(env.phone)['id'] == task['id']
        assert intent_repo.get_task(task['id'])['status'] == 'waiting_contact'
        await env.receive('teste@example.invalid', 'background-email')
        await env.receive('15h', 'background-choice')
        assert intent_repo.get_task(task['id'])['status'] == 'completed'
    asyncio.run(run())


def test_transition_audit_records_source_reason_and_does_not_duplicate(env):
    env.get_contact(env.phone)
    task = intent_repo.create_task(env.phone, 'meeting', 'audit-test', {'intent':env.definition}, 0)
    assert intent_repo.transition(task['id'], ['detected'], 'cancelled', reason='test_explicit_cancel')
    assert not intent_repo.transition(task['id'], ['detected'], 'cancelled', reason='duplicate')
    events = [row for row in intent_repo.list_audit(task['id']) if row['event']=='state_transition']
    assert len(events)==1
    details=events[0]['details']
    assert details['from']=='detected' and details['to']=='cancelled'
    assert details['reason']=='test_explicit_cancel'
    assert details['source'].endswith('test_transition_audit_records_source_reason_and_does_not_duplicate')
    assert set(details)=={'from','to','source','reason'}


def test_contact_ai_on_is_answered_by_general_ai_and_never_by_intents(env):
    """Contact AI on + global on: intent detection must not even classify."""
    async def run():
        env.settings['auto_reply'] = True
        env.get_contact(env.phone).set_ai_enabled(True)
        env.handler.aprocess_message = AsyncMock(return_value=SimpleNamespace(
            reply='', tool_calls=[], contact_info=None))
        await env.receive('Quero agendar', 'in-general')
        assert env.classifier.classify.await_count == 0
        assert env.handler.aprocess_message.await_count == 1
        assert intent_repo.active_task(env.phone) is None
    asyncio.run(run())


def test_global_ai_off_lets_intents_work_for_contact_with_ai_on(env):
    async def run():
        env.settings['auto_reply'] = False
        env.get_contact(env.phone).set_ai_enabled(True)
        await env.receive('Quero agendar', 'in-global-off')
        assert env.classifier.classify.await_count == 1
        assert intent_repo.active_task(env.phone)['status'] == 'waiting_contact'
    asyncio.run(run())


def test_task_turns_contact_ai_on_and_restores_off_only_if_it_did(env):
    contact = env.get_contact(env.phone)
    task = intent_repo.create_task(env.phone, 'meeting', 'ev-1', {'intent': env.definition}, 0)
    intent_repo.transition(task['id'], ['detected'], 'executing')
    assert contact_repo.get_by_phone(env.phone)['ai_enabled']
    intent_repo.transition(task['id'], ['executing'], 'completed')
    assert not contact_repo.get_by_phone(env.phone)['ai_enabled']
    # Contact AI was already on by the owner: the task must not switch it off.
    contact.set_ai_enabled(True)
    task = intent_repo.create_task(env.phone, 'meeting', 'ev-2', {'intent': env.definition}, 0)
    intent_repo.transition(task['id'], ['detected'], 'executing')
    intent_repo.transition(task['id'], ['executing'], 'completed')
    assert contact_repo.get_by_phone(env.phone)['ai_enabled']

