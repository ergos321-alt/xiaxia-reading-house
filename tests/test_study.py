import io
import os
import zipfile
from pathlib import Path
from uuid import uuid4

import pytest
from PIL import Image
from starlette.testclient import TestClient

import database
import storage
import mcp_app
from app import create_app
from epub_parser import inspect_epub_publication_path
from studio import render
from study import media_bytes
from test_source_first import make_epub

ROOT = Path(__file__).resolve().parents[1]


def test_mcp_requires_bearer(monkeypatch):
    monkeypatch.setenv("ACTION_API_TOKEN", "fixture-only")
    client = TestClient(mcp_app.app)
    for path in ("/mcp", "/mcp/"):
        assert client.post(path).status_code == 401
        assert (
            client.get(path, headers={"Authorization": "Bearer wrong"}).status_code
            == 401
        )


def test_cover_wrapper_svg_and_special_path(tmp_path):
    p = tmp_path / "special.epub"
    buf = io.BytesIO()
    Image.new("RGB", (8, 12), "green").save(buf, "PNG")
    with zipfile.ZipFile(io.BytesIO(make_epub())) as src, zipfile.ZipFile(p, "w") as z:
        for name in src.namelist():
            data = src.read(name)
            if name.endswith(".opf"):
                data = (
                    data.decode()
                    .replace(
                        "</metadata>", '<meta name="cover" content="wrap"/></metadata>'
                    )
                    .replace(
                        "</manifest>",
                        '<item id="wrap" href="Text/start.xhtml" media-type="application/xhtml+xml"/><item id="pic" href="Images/first%20one.png" media-type="image/png"/></manifest>',
                    )
                )
            z.writestr(name, data)
        z.writestr("EPUB/Images/first one.png", buf.getvalue())
        z.writestr(
            "EPUB/Text/start.xhtml",
            '<html><body><svg><image xlink:href="../Images/first%20one.png"/></svg></body></html>',
        )
    meta = inspect_epub_publication_path(p.name, p)
    assert meta.cover_archive_path == "EPUB/Images/first one.png"
    assert meta.cover_byte_size == len(buf.getvalue())
    p.write_bytes(make_epub())
    assert not inspect_epub_publication_path(p.name, p).cover_asset_path


def test_media_and_long_chinese():
    with pytest.raises(ValueError):
        media_bytes(b'<svg onload="alert(1)"/>')
    for invalid in (b"ID3abcd", b"RIFF0000WAVE"):
        with pytest.raises(ValueError):
            media_bytes(invalid)
    binary = render(
        "月色。静かな水面。" * 120, dict(title="水", author="山"), dict(size=42)
    )
    data, mime = media_bytes(binary)
    assert mime == "image/png"
    with Image.open(io.BytesIO(data)) as img:
        assert img.width == 1440 and img.height > 1920


@pytest.fixture
def local(monkeypatch):
    url = os.getenv("STUDY_TEST_DB")
    if url != "postgresql://postgres@127.0.0.1:55549/postgres":
        pytest.skip("requires dedicated loopback PostgreSQL fixture")
    from study_db import create_fixture

    url = create_fixture()
    database.close_pool()
    app = create_app(
        dict(
            TESTING=True,
            DATABASE_URL=url,
            PRIVATE_ACCESS_PASSWORD="fixture",
            ACTION_API_TOKEN="fixture",
            SECRET_KEY="fixture",
            SUPABASE_URL="https://example.invalid",
            SUPABASE_SERVICE_ROLE_KEY="fixture",
            SUPABASE_STORAGE_BUCKET="fixture",
            SESSION_COOKIE_SECURE=False,
        )
    )
    app.testing = True
    objects = {}
    monkeypatch.setattr(
        storage, "upload_bytes", lambda key, data, mime: objects.update({key: data})
    )
    monkeypatch.setattr(storage, "download_bytes", objects.__getitem__)
    web, ai = app.test_client(), app.test_client()
    ai.environ_base["HTTP_AUTHORIZATION"] = "Bearer fixture"
    assert web.get("/api/study").status_code == 401
    assert web.post("/login", data={"password": "fixture"}).location == "/study"
    monkeypatch.setattr(
        storage,
        "upload_file",
        lambda key, f, mime: objects.update({key: Path(f).read_bytes()}),
    )
    assert (
        web.post(
            "/api/books",
            data={
                "file": (io.BytesIO("湖山依旧，晚风拂过山间。".encode()), "测试.txt")
            },
        ).status_code
        < 300
    )
    yield web, ai
    database.close_pool()


def test_private_deploy_art(local, monkeypatch, tmp_path):
    import study

    web, anonymous = local
    monkeypatch.setattr(study, "__file__", str(tmp_path / "study.py"))
    monkeypatch.setattr(database, "fetch_all", lambda *a: [
        {"payload": b"first"}, {"payload": b"second"}
    ])
    study._private_art.cache_clear()
    try:
        path = "/study/art/room.png"
        assert anonymous.get(path).status_code in (302, 401, 403)
        res = web.get(path)
        assert res.data == b"firstsecond" and res.mimetype == "image/png"
        assert res.cache_control.private
        assert web.get("/study/art/no.png").status_code == 404
    finally:
        study._private_art.cache_clear()


def test_migration_replay_and_history(local):
    sql = (ROOT / "migrations/20261212134806_v3_study.sql").read_text(encoding="utf8")
    import psycopg

    with psycopg.connect(
        local[0].application.config["DATABASE_URL"], autocommit=True
    ) as c:

        def fingerprints():
            return [
                c.execute(
                    f"select count(*),md5(string_agg(md5(t::text),'' order by md5(t::text))) from {table} t"
                ).fetchone()
                for table in "books book_assets chapters annotations xiaxia_thoughts annotation_replies reading_progress ai_reading_state publication_reading_progress book_memory_state".split()
            ]

        before = fingerprints()
        c.execute(sql)
        c.execute(sql)
        assert before == fingerprints()
        assert (
            c.execute(
                "select count(*) from pg_class where relnamespace=current_schema()::regnamespace and relname like 'study_%' and relkind='r' and relrowsecurity"
            ).fetchone()[0]
            == 4
        )


def test_conflict_forgery_mail_and_restore(local):
    web, ai = local
    p = dict(
        kind="journal",
        author="user",
        id=str(uuid4()),
        data=dict(text="a", blocks=[dict(text="b")]),
    )
    a = ai.post("/api/study", json=p).json["item"]
    assert a["author"] == "xiaxia"
    assert ai.post("/api/study", json=p).json["item"]["version"] == 1
    a["data"]["text"] = "changed"
    b = web.post("/api/study", json=a).json["item"]
    assert b["version"] == 2 and b["editor"] == "user"
    assert ai.post("/api/study", json=a).status_code == 409
    history = ai.get("/api/study?history=" + a["id"]).json["items"]
    assert [r["data"]["text"] for r in history] == ["changed", "a"]
    assert (
        web.post("/api/study", json={**b, "data": history[-1]["data"]}).json["item"][
            "version"
        ]
        == 3
    )
    letter = ai.post(
        "/api/study", json=dict(kind="letter", data=dict(text="hello", read=True))
    ).json["item"]
    assert not letter["data"]["read"]
    letter["read"] = True
    assert ai.post("/api/study", json=letter).status_code == 403
    letter["data"]["text"] = "forged"
    assert web.post("/api/study", json=letter).json["item"]["data"] == dict(
        text="hello", title="", read=True
    )


def test_reread_anchor_and_png(local):
    web, ai = local
    row = database.fetch_one(
        "select id,book_id,chapter_index,content_html from chapters order by created_at limit 1"
    )
    from reading import _chapter_blocks

    block = _chapter_blocks(row["content_html"])[0]
    book, chapter = str(row["book_id"]), str(row["id"])
    data = dict(
        chapter_id=chapter,
        start_offset=0,
        end_offset=3,
        start_block_id=block["block_id"],
        end_block_id=block["block_id"],
    )
    p = dict(
        kind="excerpt",
        book_id=book,
        data=dict(source=data, style=dict(ink="#%06x" % (uuid4().int % 16777216))),
    )
    preview = web.post("/api/study/preview", json=p)
    assert preview.status_code == 200
    item = ai.post("/api/study", json=p).json["item"]
    assert item["data"]["text"] == block["text"][:3]
    path = "/api/study/media/" + item["data"]["output"]
    assert web.application.test_client().get(path).status_code == 401
    assert web.get(path).data == preview.data
    p["data"]["source"]["selected_text"] = "invented"
    assert web.post("/api/study", json=p).status_code == 400
    old = database.fetch_one("select * from reading_progress where book_id=%s", (book,))
    key = web.post(
        "/api/study", json=dict(kind="round", book_id=book, data=dict(shared=True))
    ).json["item"]["id"]
    params = dict(round_id=key, book_id=book)
    url = f"/api/books/{book}/progress?round={key}"
    assert (
        web.put(
            url,
            json=dict(
                chapter_id=chapter,
                chapter_index=row["chapter_index"],
                position=dict(block_id=block["block_id"]),
                percentage=100,
            ),
        ).status_code
        == 200
    )
    assert not ai.post("/api/study/round", json=params).json["shared_completed"]
    assert (
        web.post("/api/study/round", json={**params, "chapter_id": chapter}).status_code
        == 200
    )
    assert (
        web.post(
            "/api/study/round", json={**params, "rating": 4, "reflection": "blind"}
        ).status_code
        == 200
    )
    assert "blind" not in ai.post("/api/study/round", json=params).get_data(
        as_text=True
    )
    assert (
        ai.post(
            "/api/study/round", json={**params, "rating": 5, "reflection": "not yet"}
        ).status_code
        == 409
    )
    assert (
        database.fetch_one("select * from reading_progress where book_id=%s", (book,))
        == old
    )

    assert (
        ai.post(
            "/api/ai/progress?round=" + key,
            json=dict(
                book_id=book, chapter_id=chapter, chunk_index=0, chapter_completed=True
            ),
        ).status_code
        == 200
    )
    revealed = ai.post(
        "/api/study/round", json={**params, "rating": 5, "reflection": "now"}
    ).json
    assert revealed["shared_completed"] and revealed["revealed"]
    assert {r["reflection"] for r in revealed["states"]} == {"now", "blind"}
    assert (
        web.post(
            "/api/study/round", json={**params, "rating": 2, "reflection": "replace"}
        ).status_code
        == 409
    )
