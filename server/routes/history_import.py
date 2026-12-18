"""Authenticated, opt-in history import. Closing the UI does not stop the job."""
import asyncio
import math
import re
import time
from datetime import datetime

from fastapi import FastAPI
from fastapi.responses import JSONResponse

from db.repositories import history_repo as repo
from gowa import binary
from server.helpers import _ok, _err
from server.history_import import HistoryRun, MEDIA

BASE = '/api/whatsapp/history-import'


def register_routes(app: FastAPI, deps) -> None:
    app.state.history_task = None
    app.state.history_run = None

    @app.get(BASE + '/status')
    async def status():
        account = await asyncio.to_thread(deps.gowa_client.history_account)
        version = await asyncio.to_thread(binary.installed_version)
        run, legacy, blocked = await asyncio.to_thread(repo.snapshot, account) if account else (None, False, False)
        return _ok(dict(account=account, supported=binary.version_cmp(version, '9.4.0') >= 0,
                        run=run, legacy=legacy, blocked=blocked,
                        message='Esta base já recebeu histórico de outra conta. Conecte a conta original.' if blocked else ''))

    @app.post(BASE)
    async def start(body: dict):
        if body.keys() - {'start_at', 'expected_account', *MEDIA.values()} or any(
                not isinstance(body.get(key, False), bool) for key in MEDIA.values()):
            return _err('Opções de importação inválidas.')
        try:
            dt = datetime.fromisoformat(body.get('start_at', ''))
            start_at = dt.timestamp()
            if not dt.tzinfo or not math.isfinite(start_at) or not 0 <= start_at < time.time():
                raise ValueError
        except (TypeError, ValueError, OverflowError, OSError):
            return _err('Informe uma data válida, com fuso horário, até hoje.')
        expected = body.get('expected_account')
        if not isinstance(expected, str) or not re.fullmatch('[0-9]{5,20}', expected):
            return _err('Confira o número conectado.')
        account = await asyncio.to_thread(deps.gowa_client.history_account)
        if not account or account != expected:
            return _err('Confira a conexão e o número do WhatsApp antes de importar.', 409)
        kinds = [kind for kind, key in MEDIA.items() if body.get(key)]
        version = await asyncio.to_thread(binary.installed_version)
        job = HistoryRun(deps, account, start_at, kinds, version)
        if not await asyncio.to_thread(repo.claim, account, job.data):
            return _err('Já há uma importação em andamento ou a base pertence a outra conta.', 409)
        app.state.history_run = job
        app.state.history_task = asyncio.create_task(job.run())
        return JSONResponse(_ok({'run_id': job.data['run_id']}), status_code=202)

    @app.post(BASE + '/{run_id}/cancel')
    async def cancel(run_id: str):
        account = await asyncio.to_thread(deps.gowa_client.history_account)
        if not account or not await asyncio.to_thread(repo.cancel, account, run_id):
            return _err('Importação não encontrada ou já encerrada.', 409)
        job = app.state.history_run
        if job and job.data['run_id'] == run_id:
            job.stop.set()
        return _ok({'run_id': run_id})
