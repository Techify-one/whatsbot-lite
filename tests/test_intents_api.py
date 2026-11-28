"""Offline administrative API and durable repository integration checks."""
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, AsyncMock
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from db import init_db
from db.repositories import intent_repo as repo
from server.routes.intents import register_routes

@pytest.fixture
def env(tmp_path,monkeypatch):
    init_db(tmp_path/'test.db')
    monkeypatch.setenv('WHATSBOT_INTENT_KEY_FILE',str(tmp_path/'key'))
    class Settings(dict):
        def save(self): pass
    settings=Settings(auto_reply=False,web_password_hash='protected',intent_classifier={'provider':'jev','model':'jev-1.14.0','base_url':'https://api.typesafe.ai/v1'})
    handler=SimpleNamespace(api_key='executor',_tool_executors={'calendar_free':(lambda:None,'calendar')},
        _tool_default_labels={},_disabled_tools=set(),intent_tool_metadata={'calendar_free':{'effect':'read','capability':'calendar.availability'}})
    runtime=SimpleNamespace(approve=AsyncMock(),simulate=AsyncMock(return_value={'actionable':False}))
    app=FastAPI();register_routes(app,SimpleNamespace(settings=settings,agent_handler=handler,intent_runtime=runtime))
    return TestClient(app),settings,handler,runtime

def definition(**kw):
    return dict(id='meeting',name='Reunião',description='Agendar reunião',**kw)

def test_crud_scope_tools_and_disabled_default(env):
    client,_,_,_=env
    assert client.post('/api/intents',json=definition()).status_code==200
    assert repo.get_intent('meeting')['enabled'] is False
    assert client.put('/api/intents/meeting',json={'enabled':True}).status_code==400
    assert client.put('/api/intents/meeting',json={'enabled':True,'contacts':['123'],'tools':['not_allowed']}).status_code==400
    assert client.put('/api/intents/meeting',json={'enabled':True,'contacts':['123'],'tools':['calendar_free']}).status_code==200
    assert repo.get_intent('meeting')['tools']==['calendar_free']
    assert client.post('/api/intents',json=definition()).status_code==409
    assert client.delete('/api/intents/meeting').status_code==200
    assert repo.get_intent('meeting') is None

def test_simple_action_validation_and_legacy_default(env):
    client,_,_,_=env
    assert client.post('/api/intents',json=definition()).status_code==200
    assert repo.get_intent('meeting')['action_type']=='tool'
    assert client.put('/api/intents/meeting',json={'action_type':'text','enabled':True,'allow_all_contacts':True,'response_text':'  '}).status_code==400
    assert client.put('/api/intents/meeting',json={'action_type':'text','tools':['calendar_free']}).status_code==400
    text='  Resposta exata.\nSem alterações.  '
    assert client.put('/api/intents/meeting',json={'action_type':'text','enabled':True,'allow_all_contacts':True,'response_text':text}).status_code==200
    assert repo.get_intent('meeting')['response_text']==text


def test_plugin_action_snapshot_scope_and_declaration_owner(env):
    client,_,handler,_=env
    handler._tool_executors.update({'core':(lambda:None,None),'other':(lambda:None,'other'),
                                    'disabled':(lambda:None,'calendar')})
    handler._disabled_tools.add('disabled')
    for name in ('core','other','disabled'):
        assert client.post('/api/intents',json=definition(action_type='plugin',action_plugin_id='calendar',tools=[name])).status_code==400
    assert client.post('/api/intents',json=definition(action_type='plugin',action_plugin_id='missing')).status_code==400
    assert client.post('/api/intents',json=definition(action_type='plugin',action_plugin_id='calendar')).status_code==200
    saved=repo.get_intent('meeting')
    assert saved['tools']==['calendar_free']
    assert saved['plugin_id'] is None
    assert saved['action_plugin_id']=='calendar'
    # The declaration owner is independent of the action provider.
    repo.save_intent({**saved,'plugin_id':'declarer'})
    assert client.put('/api/intents/meeting',json={'description':'changed','plugin_id':'forged'}).status_code==200
    assert repo.get_intent('meeting')['plugin_id']=='declarer'
    handler._tool_executors['calendar_new']=(lambda:None,'calendar')
    assert repo.get_intent('meeting')['tools']==['calendar_free']
    assert client.put('/api/intents/meeting',json={'description':'resnapshot'}).status_code==200
    assert repo.get_intent('meeting')['tools']==['calendar_free','calendar_new']


def test_task_listing_expires_only_safe_tasks(env):
    client,_,_,_=env
    client.post('/api/intents',json=definition())
    expired=repo.create_task('123','meeting','old',{},-1)
    unknown=repo.create_task('456','meeting','unknown',{'outcome_unknown':True},-1)
    active=repo.create_task('789','meeting','active',{},300)
    assert client.get('/api/intents/tasks').status_code==200
    assert repo.get_task(expired['id'])['status']=='expired'
    assert repo.get_task(unknown['id'])['active_slot'] is not None
    assert repo.get_task(active['id'])['status']=='detected'


def test_settings_credential_write_only_and_activation(env):
    client,settings,_,_=env
    assert client.put('/api/intents/settings',json={'enabled':True}).status_code==400
    r=client.put('/api/intents/settings',json={'api_key':'test_secret','enabled':True})
    assert r.status_code==200
    assert 'test_secret' not in r.text
    assert 'test_secret' not in str(settings)
    assert settings['auto_reply'] is False
    assert client.put('/api/intents/settings',json={'clear_api_key':True,'enabled':False}).status_code==200
    assert settings['auto_reply'] is False
    assert 'mode' not in r.json()['data']
    assert 'intent_mode' not in settings


@pytest.mark.parametrize('legacy_mode', ['automatic', 'assisted', 'disabled'])
def test_removed_mode_rejected_without_mutating_settings(env, legacy_mode):
    client, settings, _, _ = env
    before = dict(settings)
    response = client.put('/api/intents/settings', json={'mode':legacy_mode, 'enabled':True})
    assert response.status_code == 400
    assert dict(settings) == before
    assert 'mode' not in client.get('/api/intents/settings').json()['data']

def test_task_isolation_terminal_and_edit_revocation(env):
    client,_,_,_=env
    client.post('/api/intents',json=definition())
    a=repo.create_task('123','meeting','a',{},300)
    assert repo.create_task('123','meeting','b',{},300) is None
    b=repo.create_task('456','meeting','b',{},300)
    assert b
    client.put('/api/intents/meeting',json={'description':'Changed'})
    assert repo.get_task(a['id'])['status']=='cancelled'
    assert client.post('/api/intents/tasks/'+a['id']+'/pause').status_code==409
    assert repo.active_task('123') is None

def test_dry_run_no_external_action(env):
    client,_,_,runtime=env
    assert client.post('/api/intents/test',json={'text':'Não quero reunião','phone':'123'}).status_code==200
    runtime.simulate.assert_awaited_once()
    repo.append_audit(None,'classification',{'confidence':.2,'reason':'below_threshold'})
    decisions=client.get('/api/intents/decisions')
    assert decisions.status_code==200
    assert decisions.json()['data'][0]['details']['reason']=='below_threshold'
    assert repo.list_tasks()==[]

def test_plugin_contract_registration_is_disabled(env):
    from agent.intent_schema import register_plugin_intents
    _,_,handler,_=env
    handler._tool_executors={'calendar_free':(lambda:None,'calendar')}
    manifest=SimpleNamespace(raw={'intent_tools':{'calendar_free':{'effect':'read','capability':'calendar.availability'}},
        'intents':[dict(id='calendar_meeting',name='Meeting',description='Schedule',tools=['calendar_free'],enabled=True,allow_all_contacts=True)]})
    loaded=SimpleNamespace(id='calendar',manifest=manifest,tools=[({'function':{'name':'calendar_free'}},lambda:None)])
    register_plugin_intents(SimpleNamespace(loaded={'calendar':loaded}),handler)
    assert repo.get_intent('calendar_meeting')['enabled'] is False

def test_real_runtime_simulation_route(env,monkeypatch):
    from agent.intent_runtime import IntentRuntime
    from agent.intent_classifier import Classification
    from types import SimpleNamespace
    from server.routes.intents import register_routes
    client,settings,handler,_=env
    repo.save_intent(definition(enabled=False,allow_all_contacts=True))
    classifier=SimpleNamespace(classify=AsyncMock(return_value=Classification(intent_id='meeting',confidence=.98,actionable=True)))
    monkeypatch.setattr('agent.intent_runtime.get_api_key',lambda _: 'test')
    sender=AsyncMock()
    runtime=IntentRuntime(settings,handler,sender,classifier=classifier)
    app=FastAPI();register_routes(app,SimpleNamespace(settings=settings,agent_handler=handler,intent_runtime=runtime))
    response=TestClient(app).post('/api/intents/test',json={'text':'Reunião amanhã?','phone':'123'})
    assert response.status_code==200,response.text
    assert response.json()['data']['simulation'] is True
    assert response.json()['data']['would_execute'] is False
    sender.assert_not_called()
    assert repo.list_tasks()==[]

def test_uncertain_operation_requires_reconciliation_before_slot_release(env):
    client,_,_,_=env
    client.post('/api/intents',json=definition())
    task=repo.create_task('123','meeting','e',{'outcome_unknown':True},300)
    repo.transition(task['id'],['detected'],'paused')
    assert client.post('/api/intents/tasks/'+task['id']+'/approve').status_code==409
    assert client.post('/api/intents/tasks/'+task['id']+'/transfer',json={}).status_code==409
    client.put('/api/intents/meeting',json={'description':'new'})
    client.put('/api/intents/settings',json={'enabled':False})
    assert repo.active_task('123') is not None
    assert client.post('/api/intents/tasks/'+task['id']+'/transfer',json={'reconciled':True}).status_code==200
    assert repo.active_task('123') is None

def test_restart_and_delete_do_not_release_uncertain_operation(env):
    client,_,_,_=env
    client.post('/api/intents',json=definition())
    task=repo.create_task('123','meeting','e',{'outcome_unknown':True},-1)
    repo.transition(task['id'],['detected'],'executing')
    repo.recover_stale()
    assert repo.active_task('123')['status']=='paused'
    client.delete('/api/intents/meeting')
    assert repo.active_task('123')['payload']['outcome_unknown'] is True

def test_techify_activation_requires_existing_credential_and_verified_catalog(env,monkeypatch):
    from agent.intent_catalog import DEFAULT_MODEL
    from agent.intent_config import get_api_key
    client,settings,_,_=env
    request={'provider':'techify_decisions','model':DEFAULT_MODEL,'enabled':True}
    assert client.put('/api/intents/settings',json=request).status_code==400
    settings['openrouter_api_key']='techify-secret'
    verify=AsyncMock(return_value={'id':DEFAULT_MODEL})
    monkeypatch.setattr('agent.intent_catalog.require_model',verify)
    result=client.put('/api/intents/settings',json=request)
    assert result.status_code==200,result.text
    verify.assert_awaited_once_with('techify-secret',DEFAULT_MODEL)
    assert 'techify-secret' not in result.text
    assert get_api_key(settings)=='techify-secret'
    assert client.put('/api/intents/settings',json={'clear_api_key':True}).status_code==400
    # Switching to direct TypeSafe must never reuse the Techify credential.
    assert client.put('/api/intents/settings',json={'provider':'jev','model':'jev-1.14.0'}).status_code==400
    verify.side_effect=ValueError('Modelo indisponível')
    # An unchanged active configuration does not need a new catalog request.
    assert client.put('/api/intents/settings',json=request).status_code==200
    assert client.put('/api/intents/settings',json={'enabled':False}).status_code==200
    assert client.put('/api/intents/settings',json=request).status_code==400

def test_techify_models_route_is_read_only_and_unavailable_is_explicit(env,monkeypatch):
    client,settings,_,_=env
    fetch=AsyncMock(return_value={'models':[],'available':False,'reason':'Sem credencial'})
    monkeypatch.setattr('agent.intent_catalog.fetch_catalog',fetch)
    result=client.get('/api/intents/models')
    assert result.status_code==200 and result.json()['data']['available'] is False
    fetch.assert_awaited_once_with('')


@pytest.fixture
def config_env(env, monkeypatch):
    from server.routes.config import register_routes as register_config
    client, settings, handler, runtime = env
    handler.update_config = MagicMock()
    app = FastAPI()
    register_config(app, SimpleNamespace(settings=settings, agent_handler=handler,
        ws_manager=SimpleNamespace(broadcast=AsyncMock()), state=SimpleNamespace()))
    verify = AsyncMock()
    monkeypatch.setattr('agent.intent_catalog.require_model', verify)
    return TestClient(app), settings, verify


def test_config_public_classifier_safe_and_legacy_preserved(config_env):
    from agent.intent_catalog import DEFAULT_MODEL
    client, settings, verify = config_env
    settings['intent_classifier']['api_key'] = 'private-secret'
    before = dict(settings['intent_classifier'])
    result = client.get('/api/config')
    data = result.json()['data']
    assert data['intent_detection_enabled'] is False
    assert data['intent_classifier']['provider'] == 'techify_decisions'
    assert data['intent_classifier']['model'] == DEFAULT_MODEL
    assert 'private-secret' not in result.text
    assert settings['intent_classifier'] == before
    verify.assert_not_awaited()


@pytest.mark.parametrize('auto_reply', [False, True])
@pytest.mark.parametrize('enabled', [False, True])
def test_config_detection_independent_of_agent(config_env, auto_reply, enabled):
    from agent.intent_config import detection_enabled
    client, settings, verify = config_env
    result = client.put('/api/config', json={'auto_reply':auto_reply,
        'intent_detection_enabled':enabled, 'openrouter_api_key':'new-key', 'web_password':'new-password'})
    assert result.status_code == 200, result.text
    assert settings['auto_reply'] is auto_reply
    assert detection_enabled(settings) is enabled
    assert client.get('/api/config').json()['data']['intent_detection_enabled'] is enabled
    assert verify.await_count == int(enabled)
    # The existing agent checkbox must never affect enabled detection.
    assert client.put('/api/config', json={'auto_reply':not auto_reply}).status_code == 200
    assert client.get('/api/config').json()['data']['intent_detection_enabled'] is enabled
    assert verify.await_count == int(enabled)


def test_config_validation_atomic_and_catalog_only_when_relevant(config_env):
    client, settings, verify = config_env
    before = dict(settings)
    assert client.put('/api/config', json={'auto_reply':True, 'system_prompt':'changed',
        'intent_detection_enabled':True}).status_code == 400
    assert dict(settings) == before
    verify.side_effect = ValueError('Modelo indisponível')
    assert client.put('/api/config', json={'openrouter_api_key':'new-key', 'web_password':'new-password',
        'intent_detection_enabled':True}).status_code == 400
    assert dict(settings) == before
    verify.side_effect = None
    assert client.put('/api/config', json={'openrouter_api_key':'new-key',
        'intent_detection_enabled':True}).status_code == 200
    verify.reset_mock()
    assert client.put('/api/config', json={'intent_detection_enabled':True,
        'intent_classifier':{'timeout_seconds':40, 'api_key':'ignored', 'provider':'openai',
                             'base_url':'https://attacker.example'}}).status_code == 200
    verify.assert_not_awaited()
    assert settings['intent_classifier']['provider'] == 'techify_decisions'
    assert 'ignored' not in str(settings)
    snapshot = dict(settings)
    assert client.put('/api/config', json={'system_prompt':'bad', 'intent_classifier':[]}).status_code == 400
    assert dict(settings) == snapshot
    assert client.put('/api/config', json={'web_password':''}).status_code == 200
    assert settings['web_password_hash'] == ''
    assert settings['intent_classifier']['enabled'] is True
    assert client.put('/api/config', json={'openrouter_api_key':''}).status_code == 400


def test_intent_activation_without_panel_password(config_env, env):
    client, settings, verify = config_env
    settings['web_password_hash'] = ''
    settings['openrouter_api_key'] = 'test-key'
    assert client.put('/api/config', json={'intent_detection_enabled':True}).status_code == 200
    assert client.get('/api/config').json()['data']['intent_detection_enabled'] is True
    assert settings['web_password_hash'] == ''
    legacy_client, _, _, _ = env
    assert legacy_client.put('/api/intents/settings', json={'enabled':True}).status_code == 200
    assert settings['web_password_hash'] == ''


def test_config_disable_revokes_tasks_but_preserves_uncertainty(config_env):
    from agent.intent_config import detection_enabled
    client, settings, verify = config_env
    settings['intent_classifier']['enabled'] = True
    settings['auto_reply'] = True
    repo.save_intent(definition())
    pending = repo.create_task('123','meeting','pending',{},300)
    uncertain = repo.create_task('456','meeting','unknown',{'outcome_unknown':True},300)
    result = client.put('/api/config',json={'intent_detection_enabled':False})
    assert result.status_code == 200, result.text
    assert detection_enabled(settings) is False
    assert repo.get_task(pending['id'])['status'] == 'cancelled'
    assert repo.get_task(uncertain['id'])['status'] == 'paused'
    assert repo.active_task('456') is not None
    verify.assert_not_awaited()


def test_legacy_enabled_never_changes_agent_toggle(env):
    from agent.intent_config import detection_enabled
    client, settings, _, _ = env
    settings['auto_reply'] = True
    assert client.put('/api/intents/settings', json={'api_key':'secret','enabled':True}).status_code == 200
    assert settings['auto_reply'] is True
    assert detection_enabled(settings) is True
    assert client.put('/api/intents/settings', json={'enabled':False}).status_code == 200
    assert settings['auto_reply'] is True
    assert detection_enabled(settings) is False

def test_group_catalog_reads_current_whatsapp_and_reports_failure(env):
    client,_,_,_=env
    from unittest.mock import patch
    from types import SimpleNamespace
    from server.routes.intents import register_routes
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    _,settings,handler,runtime=env
    gowa=SimpleNamespace(get_joined_groups=MagicMock(return_value=[{'id':'120363123@g.us','name':'Equipe'}]))
    app=FastAPI();register_routes(app,SimpleNamespace(settings=settings,agent_handler=handler,intent_runtime=runtime,gowa_client=gowa))
    with TestClient(app) as c:
        assert c.get('/api/intents/groups').json()['data']==[{'id':'120363123@g.us','name':'Equipe'}]
        gowa.get_joined_groups.side_effect=RuntimeError('offline')
        assert c.get('/api/intents/groups').status_code==503

def test_group_scope_persists_and_rejects_invalid_ids(env):
    client,_,_,_=env
    assert client.post('/api/intents',json=definition(allow_groups=True,groups=['120363123@g.us'])).status_code==200
    assert repo.get_intent('meeting')['groups']==['120363123@g.us']
    assert client.put('/api/intents/meeting',json={'groups':['not-a-group']}).status_code==400

def test_gowa_group_catalog_normalizes_names_without_swallowing_failure():
    from gowa.client import GOWAClient
    gowa=GOWAClient()
    gowa._request=MagicMock(return_value={'results':{'data':[{'JID':'120363123@g.us','Name':'Equipe'},{'jid':'120363456@g.us','GroupName':{'Name':'Clientes'}},{'JID':'123@s.whatsapp.net','Name':'Pessoa'}]}})
    assert gowa.get_joined_groups()==[{'id':'120363456@g.us','name':'Clientes'},{'id':'120363123@g.us','name':'Equipe'}]
    gowa._request.assert_called_once_with('GET','/user/my/groups',raise_on_error=True)
    gowa._request.return_value=None
    with pytest.raises(ValueError):gowa.get_joined_groups()

def test_zero_duration_task_survives_expiration_and_restart_recovery(env):
    task=repo.create_task('unlimited','meeting','unlimited-event',{'intent':{},'context':[]},0)
    assert task['expires_at']==0
    repo.transition(task['id'],['detected'],'waiting_contact')
    repo.recover_stale(expire_only=True)
    assert repo.get_task(task['id'])['status']=='waiting_contact'
    repo.recover_stale()
    assert repo.get_task(task['id'])['status']=='waiting_contact'


def test_edit_instructions_preserves_waiting_task_but_disable_revokes(env):
    client, settings, handler, _ = env
    from agent.intent_runtime import IntentRuntime
    definition_data=definition(enabled=True, allow_all_contacts=True, action_type='text', response_text='Peça e-mail e confirme.')
    assert client.post('/api/intents',json=definition_data).status_code == 200
    saved=repo.get_intent('meeting')
    task=repo.create_task('123','meeting','editing',{'intent':saved},0)
    repo.transition(task['id'],['detected'],'waiting_contact')
    assert client.put('/api/intents/meeting',json={'response_text':'Peça o e-mail e a opção.'}).status_code == 200
    assert repo.get_task(task['id'])['status'] == 'waiting_contact'
    assert client.put('/api/intents/meeting',json={'enabled':False}).status_code == 200
    assert repo.get_task(task['id'])['status'] == 'cancelled'
    assert repo.list_audit(task['id'])[0]['event'] == 'authorization_revoked'
