"""Search grouping regression tests; only an isolated in-memory database is used."""
import pytest
from sqlalchemy import create_engine, insert

from db.repositories import contact_repo, intent_repo
from db.tables import metadata, contacts, messages


@pytest.fixture
def search_db(monkeypatch):
    engine = create_engine("sqlite://")
    metadata.create_all(engine)
    monkeypatch.setattr(contact_repo, "get_engine", lambda: engine)
    monkeypatch.setattr(intent_repo, "get_engine", lambda: engine)
    with engine.begin() as conn:
        for cid, name, pinned, ts, archived, group_name in [
            (1, "Outro", 1, 900, 0, ""),
            (2, "João", 0, 100, 0, ""),
            (3, "João Silva", 1, 50, 0, ""),
            (4, "Recente", 0, 800, 0, ""),
            (5, "João arquivado", 0, 950, 1, ""),
            (6, "", 0, 200, 0, "Equipe João"),
        ]:
            conn.execute(insert(contacts).values(
                id=cid, phone=f"551199990000{cid}", name=name,
                is_pinned=pinned, created_at=ts, updated_at=ts,
                is_archived=archived, is_group=int(bool(group_name)),
                group_name=group_name,
            ))
            conn.execute(insert(messages).values(
                id=cid, contact_id=cid, role="user", content="Fale com João", ts=ts,
            ))
    yield engine
    engine.dispose()


def test_contact_matches_precede_even_pinned_message_matches(search_db):
    rows = contact_repo.list_contacts("JOAO")
    assert [row["id"] for row in rows] == [3, 6, 2, 1, 4]
    assert [row["search_match"] for row in rows] == ["contact"] * 3 + ["message"] * 2
    assert all("match_msg_id" not in row for row in rows[:3])
    assert [row["match_msg_id"] for row in rows[3:]] == [1, 4]
    assert all("João" in row["match_snippet"] for row in rows[3:])


def test_unfiltered_list_keeps_original_order(search_db):
    rows = contact_repo.list_contacts()
    assert [row["id"] for row in rows] == [1, 3, 4, 6, 2]
    assert all("search_match" not in row for row in rows)


def test_archive_scope_and_no_results(search_db):
    assert [row["id"] for row in contact_repo.list_contacts("joao", archived=True)] == [5]
    assert contact_repo.list_contacts("missing") == []


def test_phone_matches_remain_contact_results(search_db):
    rows = contact_repo.list_contacts("5511999900002")
    assert len(rows) == 1
    assert rows[0]["search_match"] == "contact"
