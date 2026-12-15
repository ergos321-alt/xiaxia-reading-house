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
        assert key.split("/")[-1] in prints.HASHES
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
    assert set(prints.TITLES) | {"rail", "moon-paper"} == set(prints.HASHES)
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


def test_local_print_and_cleanup(local, monkeypatch):
    import json
    import storage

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
    p = dict(
        kind="excerpt",
        book_id=str(chapter["book_id"]),
        id=str(uuid4()),
        data=dict(source=ref, style=dict(print="original")),
    )
    base = "/api/study"
    context = web.post(base + "/print-context", json=p).json
    assert context["text"] == block["text"][:3]
    objects = {}
    monkeypatch.setattr(
        storage, "upload_bytes", lambda key, data, mime: objects.update({key: data})
    )
    monkeypatch.setattr(
        storage, "delete_objects", lambda keys: [objects.pop(k) for k in keys]
    )

    def save(color):
        buf = io.BytesIO()
        Image.new("RGB", (1080, 1450), color).save(buf, "JPEG")
        buf.seek(0)
        return web.post(
            base, data=dict(payload=json.dumps(p), finished=(buf, "print.jpg"))
        )

    p["proof"] = "stale"
    assert save("blue").status_code == 409 and not objects
    p["proof"] = context["proof"]
    first = save("blue").json["item"]
    assert save("blue").json["item"] == first and len(objects) == 1
    p["version"] = 1
    latest = save("red").json["item"]
    assert len(objects) == 2
    assert save("black").status_code == 409 and len(objects) == 2
    assert latest["data"]["format"] == "jpg"
    mid = first["data"]["output"]

    def remove(kind, key, version=2):
        return web.delete(
            f"{base}/{kind}/{key}", json=dict(confirm=key, version=version)
        )

    assert remove("media", mid).status_code == 409
    url = base + "/excerpt/" + p["id"]
    assert web.delete(url, json={}).status_code == 400
    assert ai.delete(url, json=dict(confirm=p["id"], version=2)).status_code != 200
    assert remove("excerpt", p["id"], 1).status_code == 409
    shared = web.post(base, json=dict(kind="decor", data=dict(media=mid))).json["item"]
    assert (
        web.post(base, json=dict(shared, data=dict(title="moved"))).status_code == 200
    )
    assert remove("excerpt", p["id"]).json == dict(removed=1, retained=1)
    assert list(objects) == ["study/" + mid]
    assert remove("media", mid).status_code == 409
    assert not ai.get(base + "?history=" + p["id"]).json["items"]
    assert database.fetch_one("select 1 from chapters where id=%s", (chapter["id"],))
    p.update(id=str(uuid4()), version=0)
    saved = save("blue").json["item"]
    assert saved["data"]["output"] == mid
    assert (
        web.post(
            base, json=dict(kind="collection", parent=p["id"], data=dict(media=mid))
        ).status_code
        == 200
    )
    assert remove("excerpt", p["id"], 1).status_code == 409
    assert len(objects) == 1

    archived = web.post(base, json=dict(saved, archived=True)).json["item"]
    assert archived["data"] == saved["data"]
    restored = web.post(base, json=dict(archived, archived=False)).json["item"]
    assert restored["data"] == saved["data"] and not restored["archived"]
    assert len(objects) == 1


def test_private_template_delete_retry(local, monkeypatch):
    import storage

    web, ai = local
    base = "/api/study/media"
    buf = io.BytesIO()
    Image.new("RGB", (128, 128), "yellow").save(buf, "PNG")
    buf.seek(0)
    item = web.post(base, data=dict(compact="1", file=(buf, "photo.png"))).json
    key = item["id"]
    assert item["mime"] == "image/jpeg"
    assert ai.get(base + "/" + key).mimetype == "image/jpeg"

    def fail(keys):
        raise storage.ObjectStorageError("fixture")

    monkeypatch.setattr(storage, "delete_objects", fail)
    assert web.delete(base + "/" + key, json=dict(confirm=key)).status_code == 502
    assert ai.get(base + "/" + key).status_code == 200
    removed = []
    monkeypatch.setattr(storage, "delete_objects", removed.extend)
    assert web.delete(base + "/" + key, json=dict(confirm=key)).json["removed"] == 1
    assert removed == ["study/" + key]
    assert ai.get(base + "/" + key).status_code == 404


def test_moon_reference_and_shared_notes(illustrations):
    assert next(iter(prints.TITLES)) == "moon" and len(prints.TITLES) == 9
    plan = prints.moon_layout("月光。\n\n生根。\n静静地。", "", "夜", [])
    assert plan["moon"] == (0, 0, 1536) and plan["height"] == 2048
    assert [item[2] for item in plan["lines"][2:5]] == [963, 1274, 1419]
    assert plan["lines"][-1][:3] == ("001", 1363, 1924)
    text = "长夜里，窗下的藤蔓沿着砖墙生长。" * 46
    notes = [("甲", "文字" * 25, "11:20"), ("乙", "共读", "11:21")]
    long = prints.moon_layout(text, "青苔", "叶", notes)
    assert long["moon"] == (704, 0, 810)
    assert long["height"] > prints.moon_layout(text, "青苔", "叶", [])["height"]
    assert text == "".join(s for s, x, *_ in long["lines"] if x == 111)
    assert [s for s, x, *_ in long["lines"] if x == 112] == ["N.  01", "N.  02"]
    assert long["lines"][-1][2] == long["height"] - 124
    for name in ["moon", "moon-paper", "rail"]:
        assert len(prints.HASHES[name]) == 64


def test_classic_browser_proofs_and_retired_output(local, monkeypatch):
    import json

    web, _ = local
    ch = database.fetch_one("select * from chapters order by created_at limit 1")
    block = _chapter_blocks(ch["content_html"])[0]["block_id"]
    ref = dict(
        chapter_id=str(ch["id"]),
        start_block_id=block,
        end_block_id=block,
        start_offset=0,
        end_offset=3,
    )
    p = dict(
        kind="excerpt",
        book_id=str(ch["book_id"]),
        id=str(uuid4()),
        data=dict(source=ref, style=dict(print="moon", notes=True)),
    )
    api = "/api/study"
    ctx = web.post(api + "/print-context", json=p).json
    assert ctx["layouts"][0] == ["moon", "生根的月亮"]
    assert (
        not web.application.test_client().get("/study/prints/moon").status_code == 200
    )
    assert web.get("/study/prints/retired").status_code == 400
    import editions

    monkeypatch.setattr(
        editions, "render", lambda *a: pytest.fail("duplicate server render")
    )
    for i, k in enumerate(editions.conf):
        p.update(version=i, proof=ctx["proof"])
        p["data"]["style"] = dict(edition=k, notes=True)
        pic = io.BytesIO()
        Image.new("RGB", (1080, 1340), "white").save(pic, "JPEG")
        pic.seek(0)
        result = web.post(
            api, data=dict(payload=json.dumps(p), finished=(pic, "saved.jpg"))
        )
        assert result.status_code == 200
        item = result.json["item"]
        assert item["data"]["style"]["edition"] == k
    # Simulate an earlier edition with a removed art key. Only the finished
    # media file and existing revision are needed for download and restore.
    with database.transaction() as c:
        c.execute(
            "update study_versions set data=jsonb_set(data,'{style}',%s::jsonb) where id=%s",
            (json.dumps({"print": "retired"}), p["id"]),
        )
    item["data"]["style"] = {"print": "retired"}
    restored = web.post(api, json=dict(item, archived=True))
    assert restored.status_code == 200
    assert web.get(api + "/media/" + item["data"]["output"]).mimetype == "image/jpeg"
