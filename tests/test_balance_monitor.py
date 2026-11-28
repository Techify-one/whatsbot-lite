"""Offline credit endpoint compatibility tests."""
import asyncio
from unittest.mock import patch

import httpx
import pytest

from server import balance_monitor


@pytest.mark.parametrize("status", [200, 401, 404, 500])
def test_credits_fallback_only_when_versioned_route_missing(monkeypatch, status: int) -> None:
    monkeypatch.setattr(balance_monitor, "LLM_API_BASE_URL", "https://provider.example/api/v1")
    paths = []

    def respond(request: httpx.Request) -> httpx.Response:
        paths.append(request.url.path)
        assert request.headers["Authorization"] == "Bearer fake-test-key"
        if request.url.path == "/api/v1/credits" and status != 200:
            return httpx.Response(status)
        return httpx.Response(200, json={"data": {"total_credits": 10, "total_usage": 3}})

    client = httpx.AsyncClient(transport=httpx.MockTransport(respond))
    with patch.object(balance_monitor.httpx, "AsyncClient", return_value=client):
        result = asyncio.run(balance_monitor.fetch_balance("fake-test-key"))
    assert paths == (["/api/v1/credits", "/api/credits"] if status == 404 else ["/api/v1/credits"])
    assert result == ({"total_credits": 10.0, "total_usage": 3.0, "remaining": 7.0}
                      if status in (200, 404) else None)


def test_custom_unversioned_base_not_rewritten(monkeypatch) -> None:
    monkeypatch.setattr(balance_monitor, "LLM_API_BASE_URL", "https://provider.example/custom")
    paths = []

    def respond(request: httpx.Request) -> httpx.Response:
        paths.append(request.url.path)
        return httpx.Response(404)

    client = httpx.AsyncClient(transport=httpx.MockTransport(respond))
    with patch.object(balance_monitor.httpx, "AsyncClient", return_value=client):
        assert asyncio.run(balance_monitor.fetch_balance("fake-test-key")) is None
    assert paths == ["/custom/credits"]


@pytest.mark.parametrize("failure", [None, "missing", "upstream", "unauthorized", "unlimited", "nan"])
def test_account_balance_uses_account_token_and_authoritative_remaining(monkeypatch, failure) -> None:
    monkeypatch.setattr(balance_monitor, "LLM_API_BASE_URL", "https://provider.example/api/v1")
    paths = []

    def respond(request: httpx.Request) -> httpx.Response:
        paths.append(request.url.path)
        assert request.url.path == "/account/api/me"
        assert request.headers["Authorization"] == "Bearer fake-account-token"
        if failure == "unauthorized":
            return httpx.Response(401)
        balance = {"limit": 10, "usage": 3, "remaining": 6.5}
        if failure == "unlimited":
            balance["remaining"] = None
        if failure == "nan":
            balance["remaining"] = "NaN"
        return httpx.Response(200, json={"ok": True, "balance_error": failure == "upstream",
                                        "balance": None if failure == "missing" else balance})

    client = httpx.AsyncClient(transport=httpx.MockTransport(respond))
    with patch.object(balance_monitor.httpx, "AsyncClient", return_value=client):
        result = asyncio.run(balance_monitor.fetch_balance("fake-key", access_token="fake-account-token"))
    assert paths == ["/account/api/me"]
    assert result == ({"total_credits": 10.0, "total_usage": 3.0, "remaining": 6.5} if failure is None else None)
