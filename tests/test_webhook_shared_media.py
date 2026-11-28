"""Offline regressions for GOWA shared contacts/locations, including echoes.

Run with: venv/bin/python tests/test_webhook_shared_media.py
Only synthetic payloads and a temporary SQLite database are used.
"""

import asyncio
from contextlib import ExitStack
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi import FastAPI
import httpx

from db import init_db
import db.engine as db_engine
from db.repositories import message_repo
from agent.memory import ContactMemory
from server.routes import webhook
from server.state import AppState


VCARD = "BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Example Office\r\nTEL;TYPE=CELL;waid=5511999990001:+55 11 99999-0001\r\nEND:VCARD"


class SharedMediaParsingTests(unittest.TestCase):
    def extract(self, data: dict, text: str = "", echo: bool = False) -> dict:
        return webhook._extract_media(data, is_from_me=echo, existing_text=text)

    def test_actual_gowa_degrees_fields_and_zero(self) -> None:
        # GOWA v9.7 event_message.go buildOtherMessageTypes forwards the raw
        # waE2E proto, not a latitude/longitude-shaped API request object.
        for key in ("location", "live_location"):
            for lat, lng in ((0, 0), (0, -46.6), (-23.5, 0), (-23.5, -46.6)):
                for echo in (False, True):
                    with self.subTest(key=key, lat=lat, lng=lng, echo=echo):
                        result = self.extract({key: {"degreesLatitude": lat, "degreesLongitude": lng}}, echo=echo)
                        self.assertEqual(result["media_type"], key)
                        self.assertEqual(result["media_path"], f"geo:{lat},{lng}")
                        self.assertEqual(result["media_extras"], {"lat": lat, "lng": lng})
                        self.assertTrue(result["text"])

    def test_location_aliases_and_persistable_details(self) -> None:
        for key in ("location", "locationMessage", "location_message"):
            for lat_key, lng_key in (("latitude", "longitude"), ("lat", "lng"), ("degrees_latitude", "degrees_longitude")):
                result = self.extract({key: {lat_key: 0, lng_key: 0, "name": "Office", "address": "Example street"}}, text="Meet here")
                self.assertEqual(result["media_path"], "geo:0,0")
                self.assertEqual(result["text"], "Meet here\n[Localização: Office]\nExample street")
        for key in ("liveLocation", "liveLocationMessage", "live_location_message"):
            result = self.extract({key: {"latitude": 1.0, "longitude": 2.0}})
            self.assertEqual(result["media_type"], "live_location")
            self.assertEqual(result["text"], "[Localização ao vivo]")
        result = self.extract({"location": {"latitude": 0, "lat": 42, "longitude": 0, "lng": 42}})
        self.assertEqual(result["media_path"], "geo:0,0")

    def test_bad_coordinates_keep_message_without_bad_geo(self) -> None:
        for coords in ({}, {"degreesLatitude": 5}, {"lat": "bad", "lng": 0},
                       {"lat": float("nan"), "lng": 0}, {"lat": 0, "lng": float("inf")},
                       {"lat": True, "lng": 0}, {"lat": 91, "lng": 0}):
            result = self.extract({"location": coords})
            self.assertEqual(result["media_type"], "location")
            self.assertIsNone(result["media_path"])
            self.assertTrue(result["text"])
        result = self.extract({"location": {"lat": 0, "lng": 0, "name": 123, "address": []}})
        self.assertEqual(result["media_path"], "geo:0,0")

    def test_contact_with_body_still_has_type_and_phone(self) -> None:
        for key in ("contact", "contactMessage", "contact_message"):
            for echo in (False, True):
                result = self.extract({key: {"displayName": "Example Office", "vcard": VCARD}}, text="Please call", echo=echo)
                self.assertEqual(result["media_type"], "contact")
                self.assertEqual(result["text"], "Please call\n[Contato compartilhado: Example Office (+55 11 99999-0001)]")
                self.assertEqual(result["media_extras"]["contacts"][0]["phone"], "+55 11 99999-0001")
        marker = "[Contato compartilhado: Example Office (+55 11 99999-0001)]"
        result = self.extract({"contact": {"displayName": "Example Office", "phone_number": "+55 11 99999-0001"}}, text=marker)
        self.assertEqual(result["text"], marker)

    def test_contact_aliases_arrays_and_every_number_survives_in_text(self) -> None:
        contacts = [{"display_name": "First", "phoneNumber": "+5511999990001"},
                    {"name": "Second", "phone": "+5511999990002"}]
        for key in ("contacts_array", "contactsArray", "contacts", "contactsArrayMessage", "contacts_array_message"):
            value = {"contacts": contacts} if key.endswith("Message") or key.endswith("_message") else contacts
            result = self.extract({key: value})
            self.assertEqual(result["media_type"], "contacts")
            self.assertEqual(len(result["media_extras"]["contacts"]), 2)
            self.assertEqual(result["text"], "[Contato compartilhado: First (+5511999990001)]\n[Contato compartilhado: Second (+5511999990002)]")

    def test_vcard_unfolding_names_and_multiple_phones(self) -> None:
        card = "BEGIN:VCARD\nN:Surname;Given;;;\nitem1.TEL;TYPE=CELL:tel:+551199\n 9990001\nTEL:+5511999990002\nEND:VCARD"
        result = self.extract({"contact": card})
        self.assertEqual(result["media_extras"]["contacts"][0]["name"], "Given Surname")
        self.assertIn("[Contato compartilhado: Given Surname (+5511999990001)]", result["text"])
        self.assertIn("[Contato compartilhado: Given Surname (+5511999990002)]", result["text"])
        result = self.extract({"contact": {"vCard": "FN:Example\\, Office\nTEL;waid=5511999990001:"}})
        self.assertIn("Example, Office (5511999990001)", result["text"])

    def test_malformed_contacts_do_not_hide_valid_array_entries(self) -> None:
        result = self.extract({"contact": {"name": 1, "phone": []}, "contacts_array": [None, 3, {}, {"name": "Valid"}]})
        self.assertEqual(result["text"], "[Contato compartilhado: Valid]")
        self.assertEqual(result["media_extras"], {"contacts": [{"name": "Valid", "phone": ""}]})
        result = self.extract({"contact": {}, "body": "Keep me"}, text="Keep me")
        self.assertEqual(result["text"], "Keep me")


class SharedMediaEndpointTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.stack = ExitStack()
        self.tmp = self.stack.enter_context(tempfile.TemporaryDirectory(prefix="whatsbot_shared_media_"))
        # Isolate and restore process-global engine state, even in a larger suite.
        for attr in ("_engine", "_db_url", "_sqlite_path"):
            self.stack.enter_context(patch.object(db_engine, attr, None))
        init_db(Path(self.tmp) / "test.db")
        self.engine = db_engine.get_engine()
        self.state = AppState()
        self.contacts = {}

        def get_contact(phone: str) -> ContactMemory:
            if phone not in self.contacts:
                self.contacts[phone] = ContactMemory(phone, default_ai_enabled=False)
            return self.contacts[phone]

        self.handler = MagicMock()
        self.handler._contacts = self.contacts
        self.handler._get_contact.side_effect = get_contact
        self.gowa = MagicMock()
        self.gowa.is_chat_archived.return_value = False
        self.gowa.get_group_name.return_value = "Synthetic group"
        self.gowa.can_bot_send_in_group.return_value = True
        self.ws = SimpleNamespace(broadcast=AsyncMock())
        values = {"auto_reply": False, "message_batch_delay": 0, "group_reply_mode": "never", "intent_classifier": {"enabled": False}}
        settings = SimpleNamespace(data_dir=Path(self.tmp), get=lambda key, default=None: values.get(key, default))
        deps = SimpleNamespace(agent_handler=self.handler, gowa_client=self.gowa, ws_manager=self.ws,
                               state=self.state, settings=settings, statics_media_dir=None,
                               intent_runtime=MagicMock())

        async def pass_filter(_name, value, _extras):
            return value

        self.stack.enter_context(patch.object(webhook, "apply_filter", side_effect=pass_filter))
        self.events = self.stack.enter_context(patch.object(webhook, "emit_with_filter", new_callable=AsyncMock))
        for name in ("astart_execution", "aend_execution", "atrack_step"):
            self.stack.enter_context(patch.object(webhook, name, new_callable=AsyncMock))
        self.stack.enter_context(patch.object(webhook.group_mentions, "build_lookup", return_value={}))
        app = FastAPI()
        webhook.register_routes(app, deps)
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://offline.test")

    async def asyncTearDown(self) -> None:
        await self.client.aclose()
        for task in list(self.state.processing_tasks.values()):
            task.cancel()
        await asyncio.gather(*self.state.processing_tasks.values(), return_exceptions=True)
        self.engine.dispose()
        self.stack.close()

    async def test_received_echo_group_and_reload_preserve_all_shared_media(self) -> None:
        cases = [
            ({"location": {"degreesLatitude": 0, "degreesLongitude": 0, "name": "Office", "address": "Example street"}}, "location", "geo:0,0", ["Office", "Example street"]),
            ({"live_location": {"degreesLatitude": 0, "degreesLongitude": -1}}, "live_location", "geo:0,-1", ["[Localização ao vivo]"]),
            ({"contact": {"displayName": "Example Office", "vcard": VCARD}, "body": "Please call"}, "contact", None, ["Please call", "+55 11 99999-0001"]),
            ({"contacts_array": [{"name": "First", "phone": "+5511999990001"}, {"name": "Second", "phone": "+5511999990002"}]}, "contacts", None, ["First (+5511999990001)", "Second (+5511999990002)"]),
        ]
        for mode in ("incoming", "echo", "group_no_mention"):
            for index, (fields, kind, path, snippets) in enumerate(cases):
                with self.subTest(mode=mode, kind=kind):
                    phone = "120363000000000000@g.us" if mode == "group_no_mention" else "5511999990099"
                    jid = phone if "@" in phone else f"{phone}@s.whatsapp.net"
                    msg_id = f"synthetic-{mode}-{index}"
                    payload = {"id": msg_id, "from": "5511999990009@s.whatsapp.net", "chat_id": jid,
                               "is_from_me": mode == "echo", **fields}
                    response = await self.client.post("/api/webhook", json={"event": "message", "payload": payload})
                    self.assertEqual(response.status_code, 200, response.text)
                    self.assertNotEqual(response.json()["data"]["status"], "ignored")
                    await asyncio.gather(*list(self.state.processing_tasks.values()))
                    contact = self.contacts[phone]
                    rows = [row for row in message_repo.get_all(contact.id) if row.get("msg_id") == msg_id]
                    self.assertEqual(len(rows), 1)
                    row = rows[0]
                    self.assertEqual(row["media_type"], kind)
                    self.assertEqual(row.get("media_path"), path)
                    self.assertEqual(row["role"], "assistant" if mode == "echo" else "user")
                    for snippet in snippets:
                        self.assertIn(snippet, row["content"])
                    broadcast = next(call.args[1]["message"] for call in self.ws.broadcast.await_args_list
                                     if call.args[0] == "new_message" and call.args[1].get("message", {}).get("msg_id") == msg_id)
                    self.assertEqual(broadcast["media_type"], kind)
                    self.assertEqual(broadcast["media_path"], path)
                    self.assertEqual(broadcast["content"], row["content"])
                    event = next(call.args[1] for call in self.events.await_args_list
                                 if call.args[0] in ("message.sent", "message.saved") and call.args[1].get("msg_id") == msg_id)
                    self.assertIsNotNone(event.get("media_extras"))
                    duplicate = await self.client.post("/api/webhook", json={"event": "message", "payload": payload})
                    self.assertEqual(duplicate.json()["data"]["status"], "duplicate")
        self.gowa.send_message.assert_not_called()
        self.handler.aprocess_message.assert_not_called()


if __name__ == "__main__":
    unittest.main()
