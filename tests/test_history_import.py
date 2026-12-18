"""Offline history import checks. Run: python tests/test_history_import.py"""
import asyncio
import itertools
import os
from pathlib import Path
import sys
import tempfile
import time
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from sqlalchemy import update, text, create_engine
from db import init_db, init_engine
from db.engine import get_engine
from db.tables import messages
from db.repositories import history_repo as repo, message_repo, contact_repo, config_repo
from gowa.client import GOWAClient, GOWASendError
from server.history_import import HistoryRun, MEDIA, timestamp, iso
from server.state import AppState
from server.file_manager import FileManager

ACCOUNT = '5511900000000'
PHONE = '5511901234567'
JID = PHONE + '@s.whatsapp.net'
START = timestamp('2026-01-01T00:00:00-03:00')


def message(mid, ts=START, text='ok', kind='', **kwargs):
    return dict(id=mid, timestamp=iso(ts), content=text, media_type=kind, is_from_me=False, **kwargs)


class FakeGowa:
    device_id = 'test'
    account = ACCOUNT

    def __init__(self):
        self.chats = [{'jid': JID, 'name': 'Cliente'}]
        self.rows = {JID: []}
        self.requests = []
        self.extra = []

    def history_account(self):
        return self.account

    def history_page(self, offset, *, jid='', start='', end='', limit=100):
        rows = self.chats
        if jid:
            rows = sorted([r for r in self.rows[jid] if (not start or timestamp(r['timestamp']) >= timestamp(start))
                           and (not end or timestamp(r['timestamp']) <= timestamp(end))],
                          key=lambda row: row['timestamp'], reverse=True)
        return rows[offset:offset+limit]

    def request_history(self, jid):
        self.requests.append(jid)
        oldest = min(self.rows[jid], key=lambda r: r['timestamp'])
        if self.extra:
            self.rows[jid].extend(self.extra.pop(0))
        return dict(anchor_message_id=oldest['id'], anchor_timestamp=oldest['timestamp'])


class HistoryTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        url = os.environ.get('WHATSBOT_TEST_DB_URL')
        if url:
            # Never clear caller tables. Each test owns a fresh PostgreSQL schema.
            from uuid import uuid4
            from sqlalchemy.engine import make_url
            from db.connection import _run_alembic_upgrade
            schema = 'history_test_' + uuid4().hex
            engine = create_engine(url)
            with engine.begin() as conn:
                conn.execute(text(f'CREATE SCHEMA {schema}'))
            def cleanup():
                get_engine().dispose()
                with engine.begin() as conn:
                    conn.execute(text(f'DROP SCHEMA {schema} CASCADE'))
                engine.dispose()
            self.addCleanup(cleanup)
            temp_url = make_url(url).update_query_dict({'options': '-csearch_path=' + schema})
            init_engine(temp_url.render_as_string(hide_password=False))
            _run_alembic_upgrade()
        else:
            init_db(root / 'test.db')
        self.gowa = FakeGowa()
        self.deps = SimpleNamespace(settings={}, state=AppState(), gowa_client=self.gowa,
                                    ws_manager=AsyncMock(), file_manager=FileManager(root), statics_media_dir=root)

    def job(self, kinds=None, version='9.6.0'):
        job = HistoryRun(self.deps, ACCOUNT, START, kinds or [], version)
        job.pause = AsyncMock(side_effect=lambda delay: None)
        return job

    async def execute(self, **kwargs):
        job = self.job(**kwargs)
        self.assertTrue(repo.claim(ACCOUNT, job.data))
        await job.run()
        data, _, _ = repo.snapshot(ACCOUNT)
        self.assertNotEqual(data['status'], 'failed', data)
        return data

    async def test_chronology_and_pages(self):
        self.gowa.rows[JID] = [message(str(i), START + i) for i in range(207)]
        self.gowa.rows[JID] += [message('early', START-1), message('future', time.time()+10),
                                message('gone', revoked=True), message('once', view_once=True),
                                message('quoted', START+206, context_metadata='{"replied_to_id":"1"}')]
        self.gowa.chats += [{'jid': 'status@broadcast'}, {'jid': '12345@lid'}, {'jid': JID}]
        data = await self.execute()
        self.assertEqual(data['counts']['inserted'], 208)
        self.assertEqual(self.gowa.requests, [])
        self.assertEqual(len(contact_repo.list_contacts()), 1)
        cid = contact_repo.get_by_phone(PHONE)['id']
        rows = message_repo.get_all(cid)
        self.assertEqual(rows[0]['ts'], START)
        self.assertEqual(rows[-1]['reply_to_msg_id'], '1')
        self.assertTrue(all(m['imported_history'] for m in rows))
        again = await self.execute()
        self.assertEqual(again['counts']['existing'], 208)
        self.assertEqual(again['counts']['inserted'], 0)
        self.assertEqual([c.args[0] for c in self.deps.ws_manager.broadcast.await_args_list], ['history_import_done'])

    async def test_remote(self):
        self.gowa.rows[JID] = [message('new', START+500)]
        self.gowa.extra = [[message('earlier', START+50)], [message('first'), message('old', START-1)]]
        result = await self.execute()
        self.assertEqual(result['status'], 'completed')
        self.assertEqual(result['counts']['inserted'], 3)
        self.assertEqual(self.gowa.requests, [JID, JID])

    async def test_no_progress_old_version_and_empty(self):
        self.gowa.rows[JID] = [message('new', START+200)]
        self.assertEqual((await self.execute(version='8.8.0'))['status'], 'partial')
        self.assertEqual(self.gowa.requests, [])
        with patch('server.history_import.WAIT_OLDER', 0):
            self.assertEqual((await self.execute())['counts']['limited'], 1)
        self.assertEqual(self.gowa.requests, [JID])
        self.gowa.rows[JID] = []
        self.assertEqual((await self.execute())['counts']['no_anchor'], 1)

    async def test_legacy_batch(self):
        c = contact_repo.get_or_create(PHONE, default_ai_enabled=False)
        contact_repo.update(c['id'], name='Manual', is_pinned=True, unread_count=5)
        message_repo.add(c['id'], 'user', 'Oi\nTem horário?', ts=START+20, msg_id='b')
        self.gowa.rows[JID] = [message('x'), message('a', START+10, 'Oi'),
                               message('b', START+11, 'Tem horário?'), message('c', START+22)]
        self.assertEqual((await self.execute())['counts']['inserted'], 1)
        self.assertEqual([m['msg_id'] for m in message_repo.get_all(c['id'])], ['x', 'b'])
        contact = contact_repo.get_by_phone(PHONE)
        self.assertTrue(contact['is_pinned'] and not contact['ai_enabled'])
        self.assertEqual((contact['name'], contact['unread_count']), ('Manual', 5))
        self.gowa.rows[JID] = [message('unproven')]
        result = await self.execute()
        self.assertGreater(result['counts']['conflicts'], 0)
        self.assertIsNone(message_repo.get_by_msg_id('unproven'))

    async def test_concurrent_live(self):
        self.gowa.rows[JID] = [message('pending'), message('processed'), message('ok')]
        self.deps.state.pending_messages[PHONE] = [{'msg_id':'pending'}]
        self.deps.state.processed_messages.add('processed')
        self.assertEqual((await self.execute())['counts']['inserted'], 1)
        self.assertIsNone(message_repo.get_by_msg_id('pending'))
        self.assertIsNone(message_repo.get_by_msg_id('processed'))
        self.assertIsNotNone(message_repo.get_by_msg_id('ok'))

    async def test_late_webhook_wins(self):
        self.gowa.rows[JID] = [message('a', text='Oi'), message('b', START+1, 'Tem horário?')]
        await self.execute()
        cid = contact_repo.get_by_phone(PHONE)['id']
        message_repo.add(cid, 'user', 'Oi\nTem horário?', msg_id='b', batch_ids=['a','b'])
        self.assertEqual(len(message_repo.get_all(cid)), 1)
        self.assertEqual((await self.execute())['counts']['inserted'], 0)
        self.assertFalse(message_repo.get_last(cid).get('imported_history'))

    async def test_arrival_during_fetch_and_account_switch(self):
        started, resume = asyncio.Event(), asyncio.Event()
        loop = asyncio.get_running_loop()
        self.gowa.rows[JID] = [message('late')]
        original = self.gowa.history_page
        def fetch(*args, **kwargs):
            if kwargs.get('jid') and not started.is_set():
                loop.call_soon_threadsafe(started.set)
                asyncio.run_coroutine_threadsafe(resume.wait(), loop).result(timeout=3)
            return original(*args, **kwargs)
        self.gowa.history_page = fetch
        task = asyncio.create_task(self.execute())
        await asyncio.wait_for(started.wait(), 3)
        cid = contact_repo.get_or_create(PHONE)['id']
        message_repo.add(cid, 'user', 'ok', msg_id='late')
        resume.set()
        await task
        self.assertEqual(len(message_repo.get_all(cid)), 1)
        self.gowa.rows[JID] = [message('other')]
        def swapped(*args, **kwargs):
            if kwargs.get('jid'):
                self.gowa.account = '999999'
            return original(*args, **kwargs)
        self.gowa.history_page = swapped
        self.assertEqual((await self.execute())['status'], 'interrupted')
        self.assertIsNone(message_repo.get_by_msg_id('other'))

    async def test_full_media_roundtrip(self):
        root = self.deps.statics_media_dir
        self.deps.settings = SimpleNamespace(data_dir=root, get=lambda k, d=None: d)
        self.deps.statics_media_dir = root / 'statics/media'
        self.deps.statics_media_dir.mkdir(exist_ok=True, parents=True)
        self.deps.statics_senditems_dir = root / 'statics/operator'
        self.gowa.rows[JID] = [message('file', kind='document', filename='Anexo.docx'),
                              message('photo', kind='image'), message('voice', kind='audio')]
        def download(mid, phone):
            self.assertEqual(phone, PHONE)
            folder = self.deps.statics_media_dir / phone / '2026-01-01'
            folder.mkdir(parents=True, exist_ok=True)
            path = folder / mid
            path.write_bytes({'file':b'PK\x03\x04data', 'photo':b'\xff\xd8\xffphoto', 'voice':b'OggSvoice'}[mid])
            return {'file_path': str(path)}
        self.gowa.download_media = Mock(side_effect=download)
        await self.execute()
        self.gowa.download_media.assert_not_called()
        data = await self.execute(kinds=['document'])
        self.assertEqual(data['counts']['document'], 1)
        row = message_repo.get_by_msg_id('file')
        self.assertIn('/private/',row['media_path'])
        self.assertTrue((root / row['media_path']).is_file())
        data = await self.execute(kinds=list(MEDIA))
        self.assertEqual((data['counts']['image'], data['counts']['audio']), (1,1))
        self.assertEqual((data['counts']['document'], data['counts']['inserted']), (0,0))
        self.assertEqual(self.gowa.download_media.call_count, 3)

    async def test_storage_limit_preserves_messages(self):
        self.deps.settings['disk_limit_gb'] = 1
        self.deps.file_manager.used_bytes = Mock(return_value=1024**3)
        self.gowa.rows[JID] = [message('limit', kind='document', filename='Recibo.pdf')]
        self.gowa.download_media = Mock()
        data = await self.execute(kinds=['document'])
        self.assertEqual(data['status'], 'partial')
        self.assertIn('Limite de armazenamento', data['message'])
        self.assertEqual(data['counts']['inserted'], 1)
        self.gowa.download_media.assert_not_called()
        self.assertIsNone(message_repo.get_by_msg_id('limit').get('media_path'))

    async def test_archive_flag_only_on_new_chats(self):
        self.gowa.rows[JID] = [message('new')]
        await self.execute()
        self.assertFalse(contact_repo.get_by_phone(PHONE)['is_archived'])
        self.gowa.chats[0]['archived'] = True
        await self.execute()
        self.assertFalse(contact_repo.get_by_phone(PHONE)['is_archived'])

    async def test_repeated_page(self):
        self.gowa.history_page = Mock(return_value=[{'jid': JID}] * 100)
        job = self.job()
        self.assertTrue(repo.claim(ACCOUNT, job.data))
        await job.run()
        self.assertEqual(job.data['status'],'failed')
        self.assertEqual(self.gowa.history_page.call_count, 2)

    async def test_groups_and_sandbox(self):
        group = '123456789@g.us'
        self.gowa.chats += [{'jid': group, 'name':'Grupo', 'archived':True}]
        self.gowa.rows[group] = [message('group', sender_display_name='Pessoa')]
        self.gowa.rows[JID] = [message('sandbox')]
        config_repo.set('sandbox_contact.'+PHONE, True)
        await self.execute()
        c = contact_repo.get_by_phone(group)
        self.assertTrue(c['is_group'] and c['is_archived'])
        self.assertEqual(message_repo.get_last(c['id'])['content'], '[Pessoa]: ok')
        self.assertIsNone(contact_repo.get_by_phone(PHONE))

    async def test_choices(self):
        rows = [message(k+str(d), START, 'Legenda', k, filename='Nota.pdf') | {'is_from_me': d}
                for k in ('ptt','image','document','video','sticker') for d in (True,False)]
        self.gowa.rows[JID] = rows
        for flags in itertools.product([False, True], repeat=3):
            kinds = [k for k, yes in zip(MEDIA, flags) if yes]
            with patch('server.history_media.recover', new=AsyncMock(return_value=10)) as recover:
                result = await self.execute(kinds=kinds)
                self.assertEqual(result['counts']['bytes'], len(kinds)*20)
                self.assertCountEqual([c.args[1]['media_type'] for c in recover.await_args_list], kinds*2)
        self.assertEqual(message_repo.get_by_msg_id('documentTrue')['media_name'], 'Nota.pdf')
        self.assertEqual(message_repo.get_by_msg_id('documentTrue')['status'], 'operator')
        self.assertEqual(len(contact_repo.list_contacts()), 1)
        with get_engine().begin() as conn:
            conn.execute(update(messages).where(messages.c.role=='user').values(media_state='removed'))
            conn.execute(update(messages).where(messages.c.role=='assistant').values(media_path='present'))
        self.assertEqual(repo.candidates(ACCOUNT, START, time.time(), list(MEDIA), 0), [])

    async def test_fencing_and_cancel(self):
        job = self.job()
        self.assertTrue(repo.claim(ACCOUNT, job.data))
        self.assertFalse(repo.claim(ACCOUNT, self.job().data))
        self.assertTrue(repo.cancel(ACCOUNT, job.data['run_id']))
        await job.run()
        self.assertEqual(repo.snapshot(ACCOUNT)[0]['status'], 'cancelled')
        self.assertFalse(repo.claim('000000', self.job().data))
        self.assertTrue(repo.snapshot('000000')[2])
        self.gowa.account = 'another'
        self.assertEqual((await self.execute())['status'], 'interrupted')
        self.assertFalse(repo.checkpoint(job.data))

    async def test_gowa_strict(self):
        g = GOWAClient()
        g._request = Mock(return_value={'results':{'data':[]}})
        self.assertEqual(g.history_page(100, jid=JID, start=iso(START)), [])
        self.assertEqual(g._request.call_args.kwargs['params']['offset'], 100)
        g._request.return_value = {'results':{}}
        with self.assertRaises(GOWASendError):
            g.history_page(0)
        g.get_status = Mock(return_value={'results':{'is_logged_in':True,'jid':ACCOUNT+':22@s.whatsapp.net'}})
        self.assertEqual(g.history_account(), ACCOUNT)
        g.get_status.return_value['results']['device_id']='other'
        self.assertEqual(g.history_account(), '')


if __name__ == '__main__':
    unittest.main()
