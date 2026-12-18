"""Administrative intentions API. Uses the same panel authentication/instance boundary."""
from typing import Any
import asyncio
from fastapi import Request, UploadFile, File
from fastapi.responses import FileResponse
from agent import intent_attachments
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

    def cleanup_files(previous: dict | None = None) -> None:
        """Drop stored files no intention refers to.

        Files the ``previous`` definition had go at once (a removed file is also
        revoked for running tasks); other unreferenced files only after a day, so
        an editor still open keeps its fresh uploads.
        """
        keep=intent_attachments.referenced_ids(intent_repo.list_intents())
        intent_attachments.remove_unreferenced(keep,min_age_seconds=24*3600,
                                               dropped=intent_attachments.referenced_ids([previous]))

    @app.post('/api/intents/files')
    async def upload_file(file: UploadFile = File(...)) -> Any:
        """Store one file for the editor; it is linked to an intention when the intention is saved."""
        async def chunks():
            while True:
                block=await file.read(1024*1024)
                if not block: return
                yield block
        blocks=[]
        size=0
        try:
            async for block in chunks():
                size+=len(block)
                if size>intent_attachments.MAX_FILE_BYTES:
                    raise intent_attachments.AttachmentError(f"O arquivo passa do limite de {intent_attachments.MAX_FILE_BYTES // 1024 ** 2} MB.")
                blocks.append(block)
            stored=await asyncio.to_thread(intent_attachments.store,file.filename or 'arquivo',blocks,mime=file.content_type)
        except intent_attachments.AttachmentError as exc:
            return _err(str(exc))
        except OSError:
            return _err('Não foi possível guardar o arquivo. Verifique o espaço em disco.',500)
        # Old unsaved uploads (editor closed without saving) are cleaned on the way.
        await asyncio.to_thread(cleanup_files)
        return _ok(stored)

    @app.get('/api/intents/files/{file_id}')
    async def file_preview(file_id:str, download: bool = False) -> Any:
        """Stream an attachment to the editor (authenticated, unlike /statics)."""
        path=intent_attachments.path_for(file_id)
        if path is None: return _err('Arquivo não encontrado.',404)
        from server import file_manager
        shown=await asyncio.to_thread(file_manager.preview_mime,path)
        inline=not download and shown is not None
        name=next((a.get('file_name') for i in intent_repo.list_intents() for a in i.get('attachments') or []
                   if a.get('id')==file_id),None) or path.name
        return FileResponse(str(path),media_type=shown or 'application/octet-stream',filename=name,
                            content_disposition_type='inline' if inline else 'attachment',
                            headers={'X-Content-Type-Options':'nosniff','Cache-Control':'private, max-age=60'})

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
            saved=intent_repo.save_intent(data)
            await asyncio.to_thread(cleanup_files)
            return _ok(saved)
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
            saved=intent_repo.save_intent(data)
            await asyncio.to_thread(cleanup_files,old)
            return _ok(saved)
        except (ValueError,TypeError) as exc: return _err(str(exc))

    @app.delete('/api/intents/{id}')
    async def delete(id:str) -> Any:
        old=intent_repo.get_intent(id)
        intent_repo.delete_intent(id)
        await asyncio.to_thread(cleanup_files,old)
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
