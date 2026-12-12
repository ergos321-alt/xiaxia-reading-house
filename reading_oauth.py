"""ChatGPT-only OAuth provider. Opaque capabilities are confined to /mcp."""

import base64
import hashlib
import hmac
import re
import secrets
import time
from urllib.parse import urlencode
from uuid import uuid4

from flask import (
    Blueprint,
    current_app,
    jsonify,
    redirect,
    render_template,
    request,
    session,
)
from itsdangerous import URLSafeSerializer, BadSignature

import database as db

bp = Blueprint("reading_oauth", __name__)
ISSUER = "https://xiaxia-reading-house.onrender.com"
RESOURCE = ISSUER + "/mcp"
META = ISSUER + "/.well-known/oauth-protected-resource/mcp"
SCOPE = "reading"
METHODS = ["none", "client_secret_basic", "client_secret_post"]
CALLBACK = re.compile(
    r"https://chatgpt\.com/(?:connector_platform_oauth_redirect|connector/oauth/[a-zA-Z0-9_-]{1,180})"
)
CHALLENGE = f'Bearer resource_metadata="{META}", scope="{SCOPE}"'


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def valid_access(token):
    if not re.fullmatch(r"rha_[A-Za-z0-9_-]{43}", token):
        return False
    return bool(
        db.fetch_one(
            """select 1 from reading_oauth where access_hash=%s and audience=%s
           and scope in ('reading','reading offline_access')
           and access_until>now() and expires>now()""",
            (digest(token), RESOURCE),
        )
    )


def signer():
    return URLSafeSerializer(
        current_app.secret_key,
        salt="reading-dcr-v1",
        signer_kwargs={"digest_method": hashlib.sha256},
    )


def secret(client):
    return hmac.new(
        current_app.secret_key.encode(),
        ("oauth-client:" + client).encode(),
        hashlib.sha256,
    ).hexdigest()


def decode(client):
    try:
        return (
            signer().loads(client)
            if client and len(client) < 1500
            else (None, None, None)
        )
    except BadSignature:
        return None, None, None


def err(error="invalid_request", status=400):
    return jsonify(error=error), status


@bp.after_request
def protect(response):
    response.headers.update(
        {
            "Cache-Control": "no-store",
            # no-referrer also suppresses Origin on browser form POSTs.
            # Keep the origin for consent, never the path or OAuth parameters.
            "Referrer-Policy": (
                "strict-origin"
                if response.mimetype == "text/html" and "Location" not in response.headers
                else "no-referrer"
            ),
            "X-Frame-Options": "DENY",
            "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
        }
    )
    return response


@bp.get("/.well-known/oauth-protected-resource")
@bp.get("/.well-known/oauth-protected-resource/mcp")
def protected():
    return jsonify(
        resource=RESOURCE,
        authorization_servers=[ISSUER],
        scopes_supported=[SCOPE],
        bearer_methods_supported=["header"],
    )


@bp.get("/.well-known/oauth-authorization-server")
def metadata():
    return jsonify(
        issuer=ISSUER,
        authorization_endpoint=ISSUER + "/oauth/authorize",
        token_endpoint=ISSUER + "/oauth/token",
        registration_endpoint=ISSUER + "/oauth/register",
        revocation_endpoint=ISSUER + "/oauth/revoke",
        scopes_supported=[SCOPE, "offline_access"],
        token_endpoint_auth_methods_supported=METHODS,
        revocation_endpoint_auth_methods_supported=METHODS,
        response_types_supported=["code"],
        grant_types_supported=["authorization_code", "refresh_token"],
        code_challenge_methods_supported=["S256"],
        authorization_response_iss_parameter_supported=True,
    )


@bp.post("/oauth/register")
def register():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return err()
    urls = data.get("redirect_uris")
    if (
        not isinstance(urls, list)
        or len(urls) != 1
        or not isinstance(urls[0], str)
        or not CALLBACK.fullmatch(urls[0])
    ):
        return err("invalid_redirect_uri")
    method = data.get("token_endpoint_auth_method", "client_secret_basic")
    if method not in METHODS:
        return err("invalid_client_metadata")
    client = signer().dumps([urls[0], method, secrets.token_hex(12)])
    out = dict(
        client_id=client,
        client_id_issued_at=int(time.time()),
        redirect_uris=urls,
        token_endpoint_auth_method=method,
        grant_types=["authorization_code", "refresh_token"],
        response_types=["code"],
        scope="reading offline_access",
    )
    if method != "none":
        out.update(client_secret=secret(client), client_secret_expires_at=0)
    return jsonify(out), 201


def confirm(manage=False):
    if request.method == "GET":
        session["consent"] = secrets.token_urlsafe(24)
        return render_template("consent.html", manage=manage)
    nonce = session.pop("consent", None)
    if (
        not nonce
        or nonce != request.form.get("csrf")
        or request.headers.get("Origin", ISSUER) != ISSUER
    ):
        return err("invalid_request", 403)
    if request.form.get("decision") != "allow":
        return "已取消。", 403
    supplied = request.form.get("password", "")
    if not supplied or not hmac.compare_digest(
        supplied.encode(), current_app.config["PRIVATE_ACCESS_PASSWORD"].encode()
    ):
        session["consent"] = secrets.token_urlsafe(24)
        return render_template("consent.html", manage=manage, error=True), 403
    return None


@bp.route("/oauth/manage", methods=["GET", "POST"])
def manage():
    response = confirm(True)
    if response is not None:
        return response
    with db.transaction() as conn:
        conn.execute("delete from reading_oauth")
    return "已撤销所有书房 OAuth 连接。网页登录及原有 Action 密钥未受影响。"


@bp.route("/oauth/authorize", methods=["GET", "POST"])
def authorize():
    q = request.args
    client = q.get("client_id")
    url, _, _ = decode(client)
    if (
        not url
        or url != q.get("redirect_uri")
        or any(len(q.getlist(k)) != 1 for k in q)
    ):
        return err()

    def back(**data):
        if "state" in q:
            data["state"] = q["state"]
        return redirect(url + "?" + urlencode(dict(data, iss=ISSUER)), 303)

    challenge = q.get("code_challenge", "")
    if (
        q.get("response_type") != "code"
        or q.get("code_challenge_method") != "S256"
        or not re.fullmatch(r"[A-Za-z0-9_-]{43}", challenge)
    ):
        return back(error="invalid_request")
    if q.get("resource", RESOURCE) != RESOURCE:
        return back(error="invalid_target")
    scopes = set((q.get("scope") or SCOPE).split())
    if SCOPE not in scopes or scopes - {SCOPE, "offline_access"}:
        return back(error="invalid_scope")
    if request.method == "POST" and request.form.get("decision") == "deny":
        return back(error="access_denied")
    response = confirm()
    if response is not None:
        return response
    code = secrets.token_urlsafe(32)
    with db.transaction() as conn:
        conn.execute("delete from reading_oauth where expires<=now()")
        conn.execute(
            """insert into reading_oauth(grant_id,client_id,challenge,audience,scope,code_hash,expires)
            values(%s,%s,%s,%s,%s,%s,now()+interval '2 minutes')""",
            (
                uuid4(),
                client,
                challenge,
                RESOURCE,
                "reading offline_access" if "offline_access" in scopes else SCOPE,
                digest(code),
            ),
        )
    return back(code=code)


def authenticate():
    data = request.form
    basic = request.authorization
    if basic and basic.type == "basic":
        client = basic.username
        if data.get("client_id", client) != client or "client_secret" in data:
            return None
        method = "client_secret_basic"
        key = basic.password
    else:
        client = data.get("client_id")
        key = data.get("client_secret")
        method = "client_secret_post" if key else "none"
    url, expected, _ = decode(client)
    if not url or method != expected:
        return None
    if method != "none" and not hmac.compare_digest(
        (key or "").encode(), secret(client).encode()
    ):
        return None
    return client


@bp.post("/oauth/revoke")
@bp.post("/oauth/token")
def exchange():
    f = request.form
    if any(len(f.getlist(k)) != 1 for k in f):
        return err()
    client = authenticate()
    if not client:
        return err("invalid_client", 401)
    if request.path == "/oauth/revoke":
        h = digest(f.get("token", ""))
        with db.transaction() as conn:
            conn.execute(
                "delete from reading_oauth where client_id=%s and (access_hash=%s or refresh_hash=%s)",
                (client, h, h),
            )
        return "", 200
    if f.get("resource", RESOURCE) != RESOURCE:
        return err("invalid_target")
    grant = f.get("grant_type")
    if grant not in ("authorization_code", "refresh_token"):
        return err("unsupported_grant_type")
    refresh = grant == "refresh_token"
    col = "refresh_hash" if refresh else "code_hash"
    key = digest(f.get("refresh_token" if refresh else "code", ""))
    with db.transaction() as conn:
        row = conn.execute(
            f"""select * from reading_oauth where {col}=%s and client_id=%s
              and audience=%s and expires>now() for update""",
            (key, client, RESOURCE),
        ).fetchone()
        if not row:
            if refresh:
                conn.execute(
                    """delete from reading_oauth where client_id=%s and grant_id in
                    (select grant_id from reading_oauth_used where digest=%s)""",
                    (client, key),
                )
            return err("invalid_grant")
        if not refresh:
            verifier = f.get("code_verifier", "")
            if not re.fullmatch(r"[a-zA-Z0-9._~-]{43,128}", verifier) or decode(client)[
                0
            ] != f.get("redirect_uri"):
                return err("invalid_grant")
            challenge = (
                base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
                .decode()
                .rstrip("=")
            )
            if not hmac.compare_digest(challenge, row["challenge"]):
                return err("invalid_grant")
        else:
            conn.execute(
                "insert into reading_oauth_used values(%s,%s)", (key, row["grant_id"])
            )
        access = "rha_" + secrets.token_urlsafe(32)
        rotate = secrets.token_urlsafe(48)
        conn.execute(
            """update reading_oauth set code_hash=null, access_hash=%s, refresh_hash=%s,
            access_until=now()+interval '1 hour',expires=now()+interval '30 days' where grant_id=%s""",
            (digest(access), digest(rotate), row["grant_id"]),
        )
    return jsonify(
        access_token=access,
        refresh_token=rotate,
        token_type="Bearer",
        scope=row["scope"],
        expires_in=3600,
    )
