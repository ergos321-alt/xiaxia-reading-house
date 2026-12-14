"""Server, gallery, auth and layout tests use no private illustrations or database."""

import hashlib
import io
from uuid import uuid4

from PIL import Image
import pytest
import database
import prints
from reading import _chapter_blocks
from test_study import local


@pytest.fixture
def illustrations(monkeypatch):
    def art(key):
        assert key.split("/")[-1] in prints.TITLES
        buf = io.BytesIO()
        size = (
            (180, 120)
            if key.split("/")[-1] in ("home", "mist", "orchard")
            else (120, 180)
        )
        Image.new("RGB", size, "#eee0c1").save(buf, "PNG")
        return buf.getvalue()

    prints.small_art.cache_clear()
    monkeypatch.setattr(prints.r2_assets, "asset", art)
    yield art
    prints.small_art.cache_clear()


@pytest.mark.parametrize("key", list(prints.TITLES) + list(prints.PHOTOS))
def test_layouts(illustrations, key):
    notes = [("知夏", "书页" * 10, "18:32"), ("张超", "花", "17:10")]
    short = prints.compose(
        key, "山光入窗，\n夜雨初歇。", "夜", "秋", illustrations("prints/home"), notes
    )
    assert short.width == 1440
    long = prints.compose(
        key,
        "雨，山间微风吹过，湖水泛着光。\n" * 26,
        "山间" * 10,
        "秋",
        illustrations("prints/home"),
        notes,
        small=True,
    )
    assert long.height / long.width > short.height / short.width


def test_text_boundaries():
    assert prints.display_text("夜雨听风", "夜雨\n\n听风") == "夜雨\n\n听风"
    assert prints.display_text("夜雨听风", "别的\n内容") == "夜雨听风"
    assert prints.display_text("夜雨 听风", "夜雨\n听风") == "夜雨\n听风"
    s = "湖边，听雨。“看看那朵花！”" * 17
    rows = list(prints.wrap(s, 680, 48))
    assert "".join(rows) == s
    assert all(
        line[0] not in prints.CLOSE and line[-1] not in prints.OPEN for line in rows
    )
    assert set(prints.TITLES) == set(prints.HASHES)
    with pytest.raises(prints.TooLong):
        prints.compose("iris", "月" * 20001, "", "")
    with pytest.raises(ValueError):
        prints.compose("../", "月", "", "")


def test_print_roundtrip_and_private_sources(local, illustrations):
    web, ai = local
    chapter = database.fetch_one(
        "select id,book_id,content_html from chapters order by created_at limit 1"
    )
    block = _chapter_blocks(chapter["content_html"])[0]
    ref = dict(
        chapter_id=str(chapter["id"]),
        start_block_id=block["block_id"],
        end_block_id=block["block_id"],
        start_offset=0,
        end_offset=3,
    )
    book = str(chapter["book_id"])
    data = dict(source=ref, style=dict(print="home", notes=True), lines="forged\ntext")
    p = dict(kind="excerpt", book_id=book, id=str(uuid4()), data=data)
    preview = "/api/study/preview"
    assert (
        web.application.test_client().post(preview + "?picker=art", json=p).status_code
        == 401
    )
    assert len(web.post(preview + "?picker=art", json=p).json["items"]) == 9
    r = web.post(preview, json=p)
    assert (
        r.status_code == 200
        and r.headers["X-Proof"] == hashlib.sha256(r.data).hexdigest()
    )
    assert web.post("/api/study", json=dict(p, proof="wrong")).status_code == 409
    saved = ai.post("/api/study", json=dict(p, proof=r.headers["X-Proof"])).json["item"]
    d = saved["data"]
    assert (
        "lines" not in d
        and d["edition_version"] == 3
        and d["text"] == block["text"][:3]
    )
    assert web.get("/api/study/media/" + d["output"]).data == r.data
    assert web.get("/api/study/media?photos=1").json["items"] == []
    for client, endpoint, extra in [
        (web, "/api/annotations", dict(comment="甲")),
        (ai, "/api/xiaxia/thoughts", dict(content="乙", scope="range")),
    ]:
        result = client.post(
            endpoint, json=dict(ref, book_id=book, selected_text=d["text"], **extra)
        )
        assert result.status_code in (200, 201)
    p["version"] = 1
    assert (
        web.post("/api/study", json=dict(p, proof=r.headers["X-Proof"])).status_code
        == 409
    )
    newer = web.post("/api/study", json=p).json["item"]
    assert {row[1] for row in newer["data"]["comments"]} == {"甲", "乙"}
    assert len(ai.get("/api/study?history=" + p["id"]).json["items"]) == 2
    pic = web.post(
        "/api/study/media",
        data={"file": (io.BytesIO(illustrations("prints/home")), "p.png")},
    ).json["id"]
    assert ai.get("/api/study/media?photos=1").json["items"][0]["id"] == pic
    assert ai.get("/api/study/media/" + pic + "?thumb=1").mimetype == "image/jpeg"
    data.update(media=pic, style=dict(print="mount"))
    assert len(web.post(preview + "?picker=photos", json=p).json["items"]) == 2
    assert web.post(preview, json=p).status_code == 200
