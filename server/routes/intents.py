"""Administrative intentions API. Uses the same panel authentication/instance boundary."""
from typing import Any
import asyncio
from fastapi import Request
from agent.intent_config import read_config, detection_enabled, get_api_key, get_legacy_api_key, set_api_key, validate_config, cancel_inactive_tasks
from agent.intent_schema import validate_definition
from db.repositories import intent_repo
from server.helpers import _ok, _err

def register_routes(app: Any,deps: Any) -> None:
    settings=deps.settings
    handler=deps.agent_handler

    def tools() -> Any:
        return [{"name":name,"label":handler._tool_default_labels.get(name,name),"plugin_id":pid,
                 "available":name not in handler._disabled_tools,
                 **getattr(handler,"intent_tool_metadata",{}).get(name,{"effect":"write","capability":""})}
                for name,(_,pid) in handler._tool_executors.items() if pid]

    def validate(data: dict) -> dict:
        registered=tools()
        return validate_definition(data,{t['name'] for t in registered if t['available']},
                                   tool_plugins={t['name']:t['plugin_id'] for t in registered})

    @app.get('/api/intents/settings')
    async def get_settings() -> Any:
        return _ok({**read_config(settings),"key_configured":bool(get_api_key(settings)),
                    "executor_configured":bool(handler.api_key),"panel_protected":bool(settings.get("web_password_hash",""))})

    @app.get('/api/intents/models')
    async def models() -> Any:
        from agent.intent_catalog import fetch_catalog
        return _ok(await fetch_catalog(settings.get('openrouter_api_key', '')))

    @app.put('/api/intents/settings')
    async def put_settings(body:dict) -> Any:
        try:
            current=read_config(settings)
            data=validate_config({**current,**body})
            if 'mode' in body:
                raise ValueError('O seletor de modo foi removido. Use Ativar detecção de intenções nas Configurações.')
            enabled=body.get('enabled',detection_enabled(settings))
            if not isinstance(enabled,bool): raise ValueError('Detecção de intenções inválida.')
            techify=data['provider']=='techify_decisions'
            key=settings.get('openrouter_api_key','') if techify else (body.get('api_key') or get_legacy_api_key(settings))
            if techify and (body.get('api_key') or body.get('clear_api_key')):
                raise ValueError('A credencial Techify é gerenciada nas Configurações do WhatsBot, não neste campo.')
            if not techify and body.get('clear_api_key'): key=''
            if enabled:
                if not key: raise ValueError('Configure a credencial Techify nas Configurações.' if techify else 'Configure a chave do classificador antes de ativar.')
                if techify and (not detection_enabled(settings) or current['provider']!=data['provider']
                                or current['model']!=data['model']):
                    from agent.intent_catalog import require_model
                    await require_model(key, data['model'])
                if not handler.api_key: raise ValueError('Configure o provedor de IA do executor nas configurações.')
            if body.get('api_key') or body.get('clear_api_key'): set_api_key(settings,key)
            settings['intent_classifier']={**settings.get('intent_classifier',{}),**data,'enabled':enabled}
            settings.save()
            if not enabled:
                await asyncio.to_thread(cancel_inactive_tasks)
            return await get_settings()
        except (ValueError,TypeError) as exc: return _err(str(exc))

    @app.get('/api/intents/groups')
    async def groups() -> Any:
        try:
            rows = await asyncio.to_thread(deps.gowa_client.get_joined_groups)
            return _ok(rows)
        except Exception:
            return _err('Não foi possível atualizar os grupos. Conecte o WhatsApp e tente novamente.', 503)

    @app.get('/api/intents/tools')
    async def get_tools() -> Any: return _ok(tools())

    @app.get('/api/intents')
    async def get_intents() -> Any: return _ok(intent_repo.list_intents())

    @app.post('/api/intents')
    async def create(body:dict) -> Any:
        try:
            data=validate(body)
            data['plugin_id']=None
            if intent_repo.get_intent(data['id']): return _err('Identificador já cadastrado.',409)
            return _ok(intent_repo.save_intent(data))
        except (ValueError,TypeError) as exc: return _err(str(exc))

    @app.put('/api/intents/{id}')
    async def edit(id:str,body:dict) -> Any:
        old=intent_repo.get_intent(id)
        if not old: return _err('Intenção não encontrada.',404)
        try:
            data=validate({**old,**body,'id':id,'plugin_id':old.get('plugin_id')})
            # Existing tasks retain their instruction snapshot. Revoke only when
            # authorization is removed, not when editing text or saving unchanged.
            from agent.intent_runtime import IntentRuntime
            runtime = deps.intent_runtime
            for task in intent_repo.list_tasks(10000):
                if task['intent_id'] != id or not task['active_slot']:
                    continue
                snapshot = task['payload'].get('intent', {})
                revoked = (not IntentRuntime._eligible(runtime, data, task['phone'], task['payload'].get('is_group', False))
                           or not set(snapshot.get('tools', [])) <= set(data.get('tools', []))
                           or snapshot.get('action_type', 'tool') != data.get('action_type', 'tool')
                           or snapshot.get('action_plugin_id') != data.get('action_plugin_id'))
                if revoked:
                    intent_repo.transition(task['id'], [task['status']],
                        'paused' if task['payload'].get('outcome_unknown') else 'cancelled')
                    intent_repo.append_audit(task['id'], 'authorization_revoked', {'reason':'intent_permissions_changed'})
            return _ok(intent_repo.save_intent(data))
        except (ValueError,TypeError) as exc: return _err(str(exc))

    @app.delete('/api/intents/{id}')
    async def delete(id:str) -> Any:
        intent_repo.delete_intent(id)
        return _ok()

    @app.get('/api/intents/decisions')
    async def decisions() -> Any: return _ok(intent_repo.list_audit(None))

    @app.get('/api/intents/tasks')
    async def tasks() -> Any:
        await asyncio.to_thread(intent_repo.recover_stale,expire_only=True)
        rows=intent_repo.list_tasks()
        for row in rows:
            row['audit']=intent_repo.list_audit(row['id'])
        return _ok(rows)

    @app.post('/api/intents/tasks/{id}/{action}')
    async def control(id:str,action:str,body:dict = {}) -> Any:
        task=intent_repo.get_task(id)
        if not task: return _err('Tarefa não encontrada.',404)
        if task['status'] in intent_repo.TERMINAL: return _err('Tarefa já encerrada.',409)
        if task['payload'].get('outcome_unknown'):
            if action not in {'cancel','transfer'} or body.get('reconciled') is not True:
                return _err('Resultado externo incerto. Verifique a integração e confirme reconciliação antes de liberar a conversa.',409)
        if action=='approve':
            if not detection_enabled(settings): return _err('Detecção de intenções desativada.')
            if not await deps.intent_runtime.approve(id): return _err('Tarefa não pode ser retomada neste estado.',409)
        else:
            target={'pause':'paused','cancel':'cancelled','transfer':'transferred'}.get(action)
            if not target: return _err('Ação inválida.')
            if not intent_repo.transition(id,[task['status']],target): return _err('Tarefa já alterada.',409)
            intent_repo.append_audit(id,'owner_control',{'action':action})
        return _ok(intent_repo.get_task(id))

    @app.post('/api/intents/test')
    async def test(body:dict) -> Any:
        text=str(body.get('text',''))[:12000]
        if not text.strip(): return _err('Informe uma mensagem de teste.')
        try:
            return _ok(await deps.intent_runtime.simulate(str(body.get('phone','')),text))
        except Exception:
            return _err('Não foi possível classificar. Confira configuração e diagnósticos; nenhuma ação foi executada.',502)
