import base64
import hashlib
import os
from pathlib import Path
from urllib.parse import urlsplit, parse_qs

import psycopg
import pytest
from starlette.testclient import TestClient
import database
import mcp_app
from app import create_app
from reading_oauth import RESOURCE, ISSUER, valid_access
from study_db import LOCAL, create_fixture

URI = "https://chatgpt.com/connector_platform_oauth_redirect"
VERIFIER = "V" * 48


@pytest.fixture
def web():
    if os.getenv("STUDY_TEST_DB") != LOCAL:
        pytest.skip("local fixture")
    url = create_fixture()
    sql = (
        Path(__file__).resolve().parents[1]
        / "migrations/20261213000100_reading_oauth.sql"
    ).read_text(encoding="utf8")
    with psycopg.connect(url, autocommit=True) as con:
        con.execute(sql)
        con.execute(sql)
    database.close_pool()
    app = create_app(
        dict(
            TESTING=True,
            DATABASE_URL=url,
            PRIVATE_ACCESS_PASSWORD="fixture",
            ACTION_API_TOKEN="original",
            SECRET_KEY="local",
            SUPABASE_URL="https://example.invalid",
            SUPABASE_SERVICE_ROLE_KEY="fixture",
            SUPABASE_STORAGE_BUCKET="fixture",
            SESSION_COOKIE_SECURE=False,
        )
    )
    yield app.test_client()
    database.close_pool()


def flow(web, method="none"):
    data = web.post(
        "/oauth/register",
        json=dict(redirect_uris=[URI], token_endpoint_auth_method=method),
    ).get_json()
    cid = data["client_id"]
    q = dict(
        client_id=cid,
        redirect_uri=URI,
        resource=RESOURCE,
        response_type="code",
        scope="reading offline_access",
        state="xyz",
        code_challenge_method="S256",
        code_challenge=base64.urlsafe_b64encode(
            hashlib.sha256(VERIFIER.encode()).digest()
        )
        .decode()
        .rstrip("="),
    )
    endpoint = "/oauth/authorize"
    assert (
        web.get(
            endpoint, query_string=dict(q, redirect_uri="https://example.invalid")
        ).status_code
        == 400
    )
    page = web.get(endpoint, query_string=q)
    assert page.status_code == 200
    assert page.headers["Referrer-Policy"] == "strict-origin"

    def consent(password):
        with web.session_transaction() as session:
            csrf = session["consent"]
        return web.post(
            endpoint,
            query_string=q,
            headers={"Origin": ISSUER},
            data=dict(decision="allow", password=password, csrf=csrf),
        )

    retry = consent("wrong")
    assert retry.status_code == 403
    assert retry.headers["Referrer-Policy"] == "strict-origin"
    res = consent("fixture")
    assert res.status_code == 303
    assert res.headers["Referrer-Policy"] == "no-referrer"
    args = parse_qs(urlsplit(res.location).query)
    assert args["iss"] == [ISSUER] and args["state"] == ["xyz"]
    params = dict(client_id=cid, resource=RESOURCE)
    opts = {}
    if method == "client_secret_basic":
        opts["auth"] = (cid, data["client_secret"])
    elif method == "client_secret_post":
        params["client_secret"] = data["client_secret"]
    form = dict(
        params,
        grant_type="authorization_code",
        code=args["code"][0],
        redirect_uri=URI,
        code_verifier=VERIFIER,
    )

    def token(body):
        return web.post("/oauth/token", data=body, **opts)

    assert token(dict(form, code_verifier="x" * 48)).status_code == 400
    assert token(dict(form, resource=ISSUER + "/else")).status_code == 400
    issued = token(form).get_json()
    assert token(form).status_code == 400
    assert valid_access(issued["access_token"])
    return params, opts, issued


@pytest.mark.parametrize(
    "method", ["none", "client_secret_basic", "client_secret_post"]
)
def test_rotation(web, method):
    params, opts, out = flow(web, method)
    data = dict(params, grant_type="refresh_token", refresh_token=out["refresh_token"])
    new = web.post("/oauth/token", data=data, **opts).get_json()
    assert valid_access(new["access_token"]) and not valid_access(out["access_token"])
    assert web.post("/oauth/token", data=data, **opts).status_code == 400
    assert not valid_access(new["access_token"])


def test_discovery_revocation(web, monkeypatch):
    assert (
        web.post("/oauth/register", json={"redirect_uris": [URI + ".evil"]}).status_code
        == 400
    )
    assert (
        web.get("/.well-known/oauth-protected-resource/mcp").get_json()["resource"]
        == RESOURCE
    )
    assert (
        web.get("/.well-known/oauth-authorization-server").get_json()["issuer"]
        == ISSUER
    )
    params, opts, out = flow(web)
    monkeypatch.setenv("ACTION_API_TOKEN", "original")
    monkeypatch.setattr(mcp_app, "host", "localhost")
    with TestClient(mcp_app.app, base_url="http://localhost:8000") as client:
        assert "resource_metadata" in client.post("/mcp").headers["www-authenticate"]

        def init(t):
            return client.post(
                "/mcp",
                headers={
                    "Authorization": "Bearer " + t,
                    "Accept": "application/json, text/event-stream",
                },
                json={
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "initialize",
                    "params": {
                        "protocolVersion": "2025-06-18",
                        "capabilities": {},
                        "clientInfo": {"name": "check", "version": "1"},
                    },
                },
            )

        assert init(out["access_token"]).status_code == 200
        assert (
            web.post(
                "/oauth/revoke", data=dict(params, token=out["refresh_token"])
            ).status_code
            == 200
        )
        assert init(out["access_token"]).status_code == 401
        assert init("original").status_code == 200
    _, _, out = flow(web)
    web.get("/oauth/manage")
    with web.session_transaction() as session:
        csrf = session["consent"]
    assert (
        web.post(
            "/oauth/manage", data=dict(csrf=csrf, decision="allow", password="fixture")
        ).status_code
        == 200
    )
    assert not valid_access(out["access_token"])
