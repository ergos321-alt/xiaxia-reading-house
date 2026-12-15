"""Authenticated study services. Append-only revisions, browser and MCP share identity rules."""

import base64
import hashlib
import io
import json
from functools import lru_cache
from pathlib import Path
from uuid import UUID, uuid4, uuid5, NAMESPACE_URL

from flask import (
    send_from_directory,
    Blueprint,
    request,
    jsonify,
    send_file,
    render_template,
)
from psycopg.types.json import Jsonb
from PIL import Image, ImageOps
from r2_assets import asset, DIGESTS
import prints
import database as db
import storage
from annotations import _thought_anchor
from auth import api_or_session_required, bearer_is_valid, web_required
from locator_bridge import map_engine_selection, LocatorBridgeError

bp = Blueprint("study", __name__)
KINDS = (
    "room",
    "decor",
    "note",
    "wish",
    "shelf",
    "shelf_group",
    "bookmark",
    "letter",
    "journal",
    "collection",
    "music",
    "reply",
    "excerpt",
    "template",
    "round",
    "highlight",
)
LATEST = "(select distinct on(id) * from study_versions order by id,version desc) v"
FIELDS = "id,version,kind,author,editor,book_id,parent,data,archived,created_at"


def actor():
    return "xiaxia" if bearer_is_valid() else "user"


def uid(value):
    return UUID(str(value)) if value else None


@lru_cache(maxsize=3)
def _private_art(name):
    rows = db.fetch_all(
        "select payload from reading_private.art where name=%s order by part", (name,)
    )
    if not rows:
        raise LookupError("Missing private scene asset")
    return b"".join(row["payload"] for row in rows)


@bp.get("/study/art/<name>")
@web_required
def art(name):
    if name not in {"lake.png", "room.png", "vase.svg"}:
        return jsonify(error="missing_art"), 404
    if (Path(__file__).parent / "study_art" / name).is_file():
        response = send_from_directory("study_art", name)
    else:
        data = _private_art(name)
        response = send_file(
            io.BytesIO(data), download_name=name, etag=hashlib.sha256(data).hexdigest()
        )
    response.headers["Cache-Control"] = "private, no-cache"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


def layer(folder, name):
    key = folder + "/" + name
    if key not in DIGESTS:
        return jsonify(error="missing_layer"), 404
    return send_file(io.BytesIO(asset(key)), download_name=name, etag=DIGESTS[key])


@bp.get("/study/editions/<name>")
@web_required
def edition_layer(name):
    return layer("editions", name)


@bp.get("/study/shelf/<name>")
@web_required
def shelf_layer(name):
    return layer("shelf", name)


@bp.get("/study/r2/<name>")
@web_required
def room_layer(name):
    if not (name == "layout.json" or name.endswith(".webp")):
        return jsonify(error="missing_layer"), 404
    return layer("r2", name)


@bp.get("/study")
@web_required
def page():
    use_r2 = request.args.get("room") != "classic" and "r2/layout.json" in DIGESTS
    return render_template("study.html", r2=use_r2)


@bp.after_request
def private(response):
    response.headers["Cache-Control"] = (
        "private, max-age=3600"
        if response.status_code == 200
        and request.endpoint
        in {
            "study.edition_layer",
            "study.print_layer",
            "study.art",
            "study.room_layer",
            "study.shelf_layer",
        }
        else "private, no-store"
    )
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@bp.errorhandler(ValueError)
@bp.errorhandler(TypeError)
@bp.errorhandler(KeyError)
def bad(_):
    return jsonify(error="invalid_study_input"), 400


@bp.errorhandler(LocatorBridgeError)
def invalid_anchor(e):
    return jsonify(error=e.code), e.status


@bp.get("/api/study")
@api_or_session_required
def listing():
    args = request.args
    limit = min(100, max(1, int(args.get("limit", 50))))
    offset = max(0, int(args.get("offset", 0)))
    history = uid(args.get("history"))
    where, params = [], []
    if history:
        where.append("id=%s")
        params.append(history)
    for key in ("kind", "book_id", "parent", "id"):
        if args.get(key):
            where.append(key + "=%s")
            params.append(args[key] if key == "kind" else uid(args[key]))
    if args.get("q"):
        where.append("data::text ilike %s")
        params.append("%" + args["q"][:200] + "%")
    table = "study_versions" if history else LATEST
    rows = db.fetch_all(
        f"select {FIELDS} from {table} where "
        + (" and ".join(where) or "true")
        + " order by created_at desc,id,version desc limit %s offset %s",
        (*params, limit + 1, offset),
    )
    if (
        args.get("kind") == "highlight"
        and not bearer_is_valid()
        and args.get("engine") == "foliate"
    ):
        from locator_bridge import legacy_locator_seed

        for row in rows:
            try:
                row["locator_seed"] = legacy_locator_seed(
                    row["book_id"], row["data"]["source"]
                )
            except LocatorBridgeError:
                pass
    return jsonify(items=rows[:limit], more=len(rows) > limit, actor=actor())


def anchor(book, data, item_id=None):
    source = data.get("source")
    if not isinstance(source, dict) or not book:
        raise ValueError
    locator = source.get("engine_locator")
    # Saved CFI metadata can lack the original browser offset. Trust only an
    # identical previously verified anchor on this book and unchanged source.
    if locator and not isinstance(locator, dict):
        raise ValueError
    saved = (
        locator
        and item_id
        and source.get("chapter_id")
        and db.fetch_one(
            """select 1 from study_versions v join books b on b.id=v.book_id
        where v.id=%s and v.book_id=%s and v.kind='excerpt'
        and b.source_sha256=%s and v.data->'source'=%s::jsonb limit 1""",
            (item_id, book, locator.get("source_sha256"), json.dumps(source)),
        )
    )
    if locator and not saved:
        result = map_engine_selection(book, locator)
        offset = locator.get("original_start")
        if type(offset) is int and offset >= 0:
            result["engine_locator"]["original_start"] = offset
    else:
        chapter = uid(source.get("chapter_id"))
        row = db.fetch_one(
            "select content_html from chapters where id=%s and book_id=%s",
            (chapter, book),
        )
        if not row:
            raise ValueError
        result = _thought_anchor("range", source, row["content_html"])
        result["chapter_id"] = chapter
        if saved:
            if any(
                result[k] != source.get(k)
                for k in (
                    "start_block_id",
                    "start_offset",
                    "end_block_id",
                    "end_offset",
                    "selected_text",
                )
            ):
                raise ValueError
            result.update(engine_locator=locator, book_id=book)
    data["source"] = json.loads(json.dumps(result, default=str))
    data["text"] = result["selected_text"]


@bp.errorhandler(prints.TooLong)
def print_limit(_):
    return jsonify(error="print_too_long"), 422


def render_excerpt(book, data, picker=None, photo=None):
    from studio import render

    info = db.fetch_one("select title,author from books where id=%s", (book,))
    data["title"] = info["title"]
    style = data.get("style") or {}
    key = style.get("print")
    if key is not None and (
        not isinstance(key, str)
        or key not in prints.TITLES
        and key not in prints.PHOTOS
        or style.get("edition")
    ):
        raise ValueError
    if data.get("media") and (
        picker == "photos" or not picker and key not in prints.TITLES
    ):
        row = db.fetch_one(
            "select object_path from study_media where id=%s and mime in ('image/png','image/jpeg')",
            (uid(data["media"]),),
        )
        if not row:
            raise ValueError
        photo = storage.download_bytes(row["object_path"])
    notes = []
    layout = style.get("edition")
    if layout or key or picker:
        from datetime import datetime, timedelta, timezone
        from editions import conf, render as compose

        if not (key or picker) and (not isinstance(layout, str) or layout not in conf):
            raise ValueError
        zone = timezone(timedelta(hours=8))
        if style.get("day") and not isinstance(style["day"], str):
            raise ValueError
        date = (
            datetime.strptime(
                style.get("day") or datetime.now(zone).date().isoformat(), "%Y-%m-%d"
            )
            .date()
            .isoformat()
        )
        style["day"] = date
        data["edition_version"] = 2
        data["author"] = info["author"]
    if style.get("notes") and (
        picker == "art"
        or key in ("home", "moon")
        or picker == "context"
        or not key
        and not picker
        and (not layout or layout in ("pair", "duet"))
    ):
        src = data["source"]
        for table, field, label, color in (
            ("annotations", "comment", "张超", "#784f32"),
            ("xiaxia_thoughts", "content", "知夏", "#425975"),
        ):
            rows = db.fetch_all(
                f"select {field} as content, created_at from {table} where book_id=%s and chapter_id=%s and start_block_id=%s and selected_text=%s and start_offset=%s and end_block_id=%s and end_offset=%s order by created_at",
                (
                    book,
                    uid(src["chapter_id"]),
                    src["start_block_id"],
                    data["text"],
                    src["start_offset"],
                    src["end_block_id"],
                    src["end_offset"],
                ),
            )
            notes.extend(
                (
                    label,
                    r["content"],
                    (
                        r["created_at"].astimezone(zone).strftime("%H:%M")
                        if layout or key or picker
                        else color
                    ),
                )
                for r in rows
                if r["content"]
            )
    if key or picker:
        lines = prints.display_text(data["text"], data.get("lines"))
        if picker == "context":
            data.update(edition_version=3, comments=notes, lines=lines)
            return dict(
                text=lines,
                title=info["title"] or "",
                author=info["author"] or "",
                notes=notes,
            )
        if picker:
            result = []
            group = prints.PHOTOS if picker == "photos" else prints.TITLES
            for template, label in group.items():
                tile = dict(key=template, title=label)
                try:
                    image = prints.compose(
                        template,
                        lines,
                        info["title"] or "",
                        info["author"] or "",
                        photo,
                        notes if template in ("home", "moon") else (),
                        small=True,
                    )
                    buf = io.BytesIO()
                    image.save(buf, "JPEG", quality=84)
                    tile["image"] = base64.b64encode(buf.getvalue()).decode("ascii")
                except prints.TooLong:
                    tile["error"] = "print_too_long"
                result.append(tile)
            return result
        image = prints.compose(
            key, lines, info["title"] or "", info["author"] or "", photo, notes
        )
        data.update(edition_version=3, pixels=list(image.size), comments=notes)
        if lines != data["text"]:
            data["lines"] = lines
        else:
            data.pop("lines", None)
        buf = io.BytesIO()
        image.save(buf, "PNG")
        return buf.getvalue()
    try:
        if layout:
            image = compose(
                layout,
                data["text"],
                photo,
                info["title"] or "",
                info["author"] or "",
                date,
                notes,
                style.get("tint"),
            )
            data.update(
                comments=notes,
                pixels=[int.from_bytes(image[i : i + 4], "big") for i in (16, 20)],
            )
            return image
        return render(data["text"], info, style, photo, notes)
    except (KeyError, ValueError) as exc:
        raise ValueError from exc


@bp.get("/study/prints/<key>")
@web_required
def print_layer(key):
    if key not in prints.HASHES:
        raise ValueError
    if request.args.get("thumb") == "1":
        return send_file(io.BytesIO(print_thumb(key)), mimetype="image/jpeg")
    return send_file(io.BytesIO(asset("prints/" + key)), mimetype="image/webp")


@lru_cache(maxsize=9)
def print_thumb(key):
    buf = io.BytesIO()
    prints.small_art(key).save(buf, "JPEG", quality=85)
    return buf.getvalue()


def print_context(book, data):
    from editions import conf

    style = data["style"]
    key = style.get("print")
    if not key and style.get("edition") not in conf and not style.get("theme"):
        raise ValueError
    context = render_excerpt(book, data, "context")
    context["proof"] = hashlib.sha256(
        json.dumps(context, sort_keys=True).encode()
    ).hexdigest()
    return context


@bp.post("/api/study/print-context")
@web_required
def context():
    p = request.json
    book = uid(p["book_id"])
    anchor(book, p["data"], uid(p.get("id")))
    ctx = print_context(book, p["data"])
    ctx["moon"] = prints.moon_layout(
        ctx["text"], ctx["title"], ctx["author"], ctx["notes"]
    )
    return jsonify(**ctx, layouts=list(prints.TITLES.items()))


def submission():
    if request.is_json:
        return request.json
    return json.loads(request.form["payload"])


def temporary():
    if "temporary" in request.files:
        binary, mime = media_bytes(
            request.files["temporary"].read(18 * 1024**2 + 1), True
        )
        if not mime.startswith("image/"):
            raise ValueError
        return binary


@bp.post("/api/study/preview")
@api_or_session_required
def preview():
    p = submission()
    data = p["data"]
    book = uid(p["book_id"])
    anchor(book, data, uid(p.get("id")))
    picker = request.args.get("picker")
    if picker in ("art", "photos"):
        return jsonify(items=render_excerpt(book, data, picker))
    png = render_excerpt(book, data, photo=temporary())
    response = send_file(io.BytesIO(png), mimetype="image/png")
    response.headers["X-Proof"] = hashlib.sha256(png).hexdigest()
    return response


@bp.post("/api/study")
@api_or_session_required
def save():
    p = submission()
    kind, data = p.get("kind"), p.get("data")
    who = actor()
    if (
        kind not in KINDS
        or not isinstance(data, dict)
        or len(json.dumps(data)) > 1500000
    ):
        raise ValueError
    book, parent = uid(p.get("book_id")), uid(p.get("parent"))
    key = uid(p.get("id")) or uuid4()
    if kind in ("room", "shelf"):
        key = uuid5(
            NAMESPACE_URL,
            "reading-house/" + kind + ("/" + str(book) if kind == "shelf" else ""),
        )
    expected = int(p.get("version", 0))
    archived = p.get("archived") is True
    if kind == "room" and data.get("scene") not in (
        None,
        "随时间",
        "春日破晓",
        "夏夜萤火",
        "秋日黄昏",
        "冬日雪景",
        "雨夜",
    ):
        raise ValueError
    if any(
        k in data and (not isinstance(data[k], (int, float)) or not 0 <= data[k] <= 100)
        for k in ("x", "y", "power")
    ):
        raise ValueError
    if "style" in data and not isinstance(data["style"], dict):
        raise ValueError
    if kind in ("shelf", "round") and not book:
        raise ValueError
    for name in ("title", "text", "link", "tags", "date", "media", "output"):
        if data.get(name) is not None and not isinstance(data[name], str):
            raise ValueError
    if data.get("link") and not data["link"].startswith("https://"):
        raise ValueError
    if "blocks" in data and (
        not isinstance(data["blocks"], list)
        or any(not isinstance(block, dict) for block in data["blocks"])
    ):
        raise ValueError
    if kind == "bookmark":
        if not book or parent:
            raise ValueError
        cfi = data.get("cfi")
        if cfi is not None:
            if (
                not isinstance(cfi, str)
                or not cfi.startswith("epubcfi(")
                or len(cfi) > 8192
            ):
                raise ValueError
        elif not uid(data.get("chapter")) or not str(data.get("block", "")).startswith(
            "b"
        ):
            raise ValueError
    if kind == "shelf_group" and (book or parent):
        raise ValueError
    if kind in ("shelf_group", "wish") and not str(data.get("title") or "").strip():
        raise ValueError
    if kind in ("letter", "reply") and not str(data.get("text") or "").strip():
        raise ValueError
    # Exact historical copies already carry a verified anchor and output.
    # Restoring or archiving one must not depend on a missing local photo.
    reuse = (
        kind == "excerpt"
        and expected
        and not request.files
        and data.get("output")
        and db.fetch_one(
            "select 1 from study_versions where id=%s and book_id is not distinct from %s::uuid and kind='excerpt' and data=%s limit 1",
            (key, book, Jsonb(data)),
        )
    )
    if not reuse and (kind in ("excerpt", "highlight") or data.get("source")):
        anchor(book, data, key if kind == "excerpt" else None)
    if kind == "shelf" and (
        not isinstance(data.get("shelves"), list)
        or not all(x in ("user", "xiaxia", "shared") for x in data["shelves"])
        or not isinstance(data.get("groups", []), list)
        or not all(isinstance(k, str) and uid(k) for k in data.get("groups", []))
        or not isinstance(data.get("rank", 0), (int, float))
    ):
        raise ValueError
    prepared = None
    if kind == "excerpt" and not reuse:
        if "finished" in request.files:
            style = data["style"]
            if style.get("print") and style["print"] not in prints.PHOTOS:
                data["media"] = None
            if data.get("media") and not db.fetch_one(
                "select 1 from study_media where id=%s and mime like 'image/%%'",
                (uid(data["media"]),),
            ):
                raise ValueError
            if p.get("proof") != print_context(book, data)["proof"]:
                return jsonify(error="proof_changed"), 409
            binary = request.files["finished"].read(8 * 1024**2 + 1)
            if len(binary) > 8 * 1024**2:
                raise ValueError
            try:
                with Image.open(io.BytesIO(binary), formats=("JPEG",)) as im:
                    if im.width != 1080 or im.height > 16000:
                        raise ValueError
                    data.update(pixels=list(im.size), format="jpg")
            except (OSError, Image.DecompressionBombError) as exc:
                raise ValueError from exc
            compact = True
        else:
            png = render_excerpt(book, data, photo=temporary())
            if p.get("proof") and p["proof"] != hashlib.sha256(png).hexdigest():
                return jsonify(error="proof_changed"), 409
            data.pop("format", None)
            binary, compact = png, False
        # Include the content ID in the idempotence comparison, but upload only
        # after the version check. Encoding does not hold a database lock.
        prepared = prepare_media(binary, compact)
        data["output"] = str(prepared[0])
    with db.transaction() as c:
        c.execute("lock table study_versions in row exclusive mode")
        c.execute("select pg_advisory_xact_lock(hashtextextended(%s,0))", (str(key),))
        old = c.execute(
            "select * from study_versions where id=%s order by version desc limit 1",
            (key,),
        ).fetchone()
        if (
            old
            and old["author"] == who
            and not expected
            and old["kind"] == kind
            and old["data"] == data
            and old["book_id"] == book
            and old["parent"] == parent
        ):
            return jsonify(item=old)
        if (
            kind == "letter"
            and old
            and old["kind"] == "letter"
            and not expected
            and old["author"] == who
            and old["parent"] == parent
            and old["book_id"] == book
            and old["data"]["text"] == data["text"]
            and old["data"].get("title", "") == data.get("title", "")
        ):
            return jsonify(item=old)
        if (old["version"] if old else 0) != expected:
            return jsonify(error="version_conflict", current=old), 409
        if old and (
            (old["kind"], old["parent"]) != (kind, parent)
            or old["book_id"] != book
            and not (kind == "wish" and not old["book_id"])
        ):
            raise ValueError
        if (
            book
            and not c.execute("select 1 from books where id=%s", (book,)).fetchone()
        ):
            raise ValueError
        if prepared is not None:
            insert_media(c, *prepared)
        if kind == "shelf":
            if old:
                data = {**old["data"], **data}
            groups = set(data.get("groups", []))
            if groups:
                existing = c.execute(
                    f"select id from {LATEST} where kind='shelf_group' and id=any(%s)",
                    ([uid(g) for g in groups],),
                ).fetchall()
                if len(existing) != len(groups):
                    raise ValueError
        if old and kind == "bookmark" and old["author"] != who:
            return jsonify(error="forbidden"), 403
        if old and kind == "room":
            # Preserve layout and unknown fields for clients predating R2.
            data = {**old["data"], **data}
        if kind == "highlight" and who != "xiaxia":
            return jsonify(error="use_annotation_endpoint"), 403
        if (
            kind == "round"
            and old
            and (
                old["author"] != who or data.get("shared") != old["data"].get("shared")
            )
        ):
            return jsonify(error="round_members_locked"), 409
        if (
            kind == "reply"
            and not c.execute(
                "select 1 from annotations where id=%s and book_id=%s union all select 1 from xiaxia_thoughts where id=%s and book_id=%s union all select 1 from study_versions where id=%s and book_id=%s and kind='highlight'",
                (parent, book, parent, book, parent, book),
            ).fetchone()
        ):
            raise ValueError
        if kind == "letter":
            if (
                parent
                and not c.execute(
                    "select 1 from study_versions where id=%s and kind='letter'",
                    (parent,),
                ).fetchone()
            ):
                raise ValueError
            if old:
                if who == old["author"] or archived or not p.get("read"):
                    return jsonify(error="immutable_letter"), 403
                data = dict(old["data"], read=True)
            else:
                data = {
                    "text": str(data["text"]),
                    "title": str(data.get("title", "")),
                    "read": False,
                }
                archived = False
        if old and kind in ("reply", "highlight") and old["author"] != who:
            return jsonify(error="author_only"), 403
        for field in ("media", "output"):
            if (
                data.get(field)
                and not c.execute(
                    "select 1 from study_media where id=%s", (uid(data[field]),)
                ).fetchone()
            ):
                raise ValueError
        row = c.execute(
            f"""insert into study_versions ({FIELDS})
            values (%s,%s,%s,%s,%s,%s,%s,%s,%s,now()) returning *""",
            (
                key,
                expected + 1,
                kind,
                old["author"] if old else who,
                who,
                book,
                parent,
                Jsonb(data),
                archived,
            ),
        ).fetchone()
    return jsonify(item=row)


def media_bytes(raw, compact=False):
    if not raw or len(raw) > 18 * 1024**2:
        raise ValueError
    if raw.startswith((b"ID3", b"\xff\xfb", b"\xff\xf3", b"\xff\xf2")):
        # Require two consecutive MPEG Layer III frames, not just an ID3 header.
        start = 0
        if raw.startswith(b"ID3"):
            if len(raw) < 10 or any(x > 127 for x in raw[6:10]):
                raise ValueError
            start = 10 + sum(x << (7 * (3 - i)) for i, x in enumerate(raw[6:10]))
        for _ in range(2):
            if len(raw) < start + 4:
                raise ValueError
            a, b, c, _flags = raw[start : start + 4]
            version = (b >> 3) & 3
            rate = (c >> 2) & 3
            index = c >> 4
            if (
                a != 255
                or b & 0xE6 != 0xE2
                or version == 1
                or rate == 3
                or index in (0, 15)
            ):
                raise ValueError
            rates = (
                [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
                if version == 3
                else [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
            )
            hz = [44100, 48000, 32000][rate] // {3: 1, 2: 2, 0: 4}[version]
            start += (144000 if version == 3 else 72000) * rates[index] // hz + (
                (c >> 1) & 1
            )
        if start > len(raw):
            raise ValueError
        return raw, "audio/mpeg"
    if raw.startswith(b"RIFF") and raw[8:12] == b"WAVE":
        import wave

        try:
            with wave.open(io.BytesIO(raw)) as stream:
                if (
                    not stream.getnframes()
                    or stream.getnchannels() > 8
                    or stream.getframerate() > 384000
                ):
                    raise ValueError
        except (wave.Error, EOFError) as exc:
            raise ValueError from exc
        return raw, "audio/wav"
    try:
        with Image.open(io.BytesIO(raw), formats=("JPEG", "PNG", "WEBP")) as image:
            if image.width * image.height > 18000000:
                raise ValueError
            image = ImageOps.exif_transpose(image)
            if "A" in image.getbands() or "transparency" in image.info:
                rgba = image.convert("RGBA")
                image = Image.new("RGB", rgba.size, "white")
                image.paste(rgba, mask=rgba.getchannel("A"))
            else:
                image = image.convert("RGB")
            image.info.clear()
            out = io.BytesIO()
            if compact:
                image.save(out, "JPEG", quality=92)
                return out.getvalue(), "image/jpeg"
            image.save(out, "PNG")
            if out.tell() > 32 * 1024**2:
                raise ValueError
            return out.getvalue(), "image/png"
    except (OSError, Image.DecompressionBombError) as e:
        raise ValueError from e


def prepare_media(raw, compact):
    binary, mime = media_bytes(raw, compact)
    key = UUID(bytes=hashlib.sha256(binary).digest()[:16])
    return key, binary, mime


def insert_media(c, key, binary, mime):
    path = f"study/{key}"
    inserted = c.execute(
        """insert into study_media(id,mime,object_path,author)
         values(%s,%s,%s,%s) on conflict do nothing returning id""",
        (key, mime, path, actor()),
    ).fetchone()
    if inserted:
        storage.upload_bytes(path, binary, mime)
    return dict(id=str(key), mime=mime)


def store_media(raw, compact=False):
    prepared = prepare_media(raw, compact)
    with db.transaction() as c:
        return insert_media(c, *prepared)


@bp.get("/api/study/media")
@api_or_session_required
def assets():
    offset = max(0, int(request.args.get("offset", 0)))
    if request.args.get("photos") == "1":
        rows = db.fetch_all(
            """select id,mime,author,created_at from study_media m
            where mime in ('image/png','image/jpeg') and not exists (select 1 from study_versions v
                where v.kind='excerpt' and v.data->>'output'=m.id::text)
            order by created_at desc,id limit 13 offset %s""",
            (offset,),
        )
        return jsonify(items=rows[:12], more=len(rows) > 12)
    rows = db.fetch_all(
        "select id,mime,author,created_at from study_media order by created_at desc,id limit 51 offset %s",
        (offset,),
    )
    return jsonify(items=rows[:50], more=len(rows) > 50)


@bp.post("/api/study/media")
@api_or_session_required
def upload():
    raw = (
        base64.b64decode(request.json.get("base64", ""), validate=True)
        if request.is_json
        else request.files["file"].read(18 * 1024**2 + 1)
    )
    return jsonify(store_media(raw, request.form.get("compact") == "1"))


@bp.get("/api/study/media/<uuid:key>")
@api_or_session_required
def media(key):
    row = db.fetch_one("select * from study_media where id=%s", (key,))
    if not row:
        return jsonify(error="missing_media"), 404
    try:
        payload = storage.download_bytes(row["object_path"])
    except storage.ObjectStorageError:
        return jsonify(error="private_storage_unavailable"), 502
    if request.args.get("thumb") == "1" and row["mime"].startswith("image/"):
        with Image.open(io.BytesIO(payload), formats=("PNG", "JPEG")) as image:
            image.thumbnail((320, 320))
            buf = io.BytesIO()
            image.convert("RGB").save(buf, "JPEG", quality=85)
            buf.seek(0)
            return send_file(buf, mimetype="image/jpeg")
    return send_file(
        io.BytesIO(payload),
        mimetype=row["mime"],
        conditional=True,
    )


@bp.get("/api/study/progress")
@api_or_session_required
def progress():
    rows = db.fetch_all("""
    with weights as (
      select c.book_id,c.id,c.title,c.chapter_index,
        sum(length(c.content_text)) over(partition by c.book_id order by c.chapter_index rows between unbounded preceding and 1 preceding) prior,
        sum(length(c.content_text)) over(partition by c.book_id) total,
        sum(case when a.chapter_id is not null then length(c.content_text) else 0 end) over(partition by c.book_id) covered
      from chapters c left join ai_chapter_completions a on a.chapter_id=c.id and a.book_id=c.book_id
    )
    select b.id, case when p.updated_at is null or p.updated_at<r.updated_at then u.title end user_chapter, x.title ai_chapter, r.position, s.last_block_id,s.last_chunk_index,
      case when p.updated_at is not null and (r.updated_at is null or p.updated_at>=r.updated_at)
        then p.progression*100 else coalesce(u.prior,0)*100.0/nullif(u.total,0) end::float user_position,
      (coalesce(x.prior,0)*100.0/nullif(x.total,0))::float ai_position,
      (x.covered*100.0/nullif(x.total,0))::float ai_coverage,
      greatest(p.updated_at,case when r.updated_at>b.created_at then r.updated_at end) user_at,
      case when s.last_chapter_read is not null then s.updated_at end xiaxia_at,
      case when p.updated_at is not null and (r.updated_at is null or p.updated_at>=r.updated_at)
        then jsonb_build_object('progression', p.progression)
        else jsonb_build_object('chapter_id',r.chapter_id,'position',coalesce(r.position,'{}')) end user_checkpoint,
      jsonb_build_object('chapter_id',s.last_chapter_read,'chunk_index',s.last_chunk_index,
                         'last_block_id',s.last_block_id,'chapter_completed',s.chapter_completed) xiaxia_checkpoint,
      m.user_completed_at,m.xiaxia_completed_at, greatest(p.updated_at,case when r.updated_at>b.created_at then r.updated_at end) last_read
    from books b left join reading_progress r on r.book_id=b.id
    left join publication_reading_progress p on p.book_id=b.id
    left join ai_reading_state s on s.book_id=b.id
    left join weights u on u.id=r.chapter_id left join weights x on x.id=s.last_chapter_read
    left join book_memory_state m on m.book_id=b.id order by last_read desc nulls last
    """)
    from shelf_positions import current_positions

    current_positions(rows)
    for row in rows:
        if row.get("last_read"):
            row["last_read"] = row["last_read"].isoformat()
    return jsonify(
        books=rows,
        basis="用户为出版物定位或章节起点，知夏为章节起点，覆盖率仅按已完成章节正文字符计",
    )


@bp.get("/api/study/history/<uuid:book>")
@api_or_session_required
def history(book):
    # Summaries only. Reflections stay behind their original reveal checks.
    rows = db.fetch_all(
        f"""
        select v.id, v.author, v.data->'shared' as shared, v.archived,
          (select min(created_at) from study_versions where id=v.id) as started,
          s.owner, s.finished_at, s.updated_at, cardinality(s.completed) as chapters,
          (select count(*) from study_trace_rounds t where t.round_id=v.id) as traces
        from {LATEST}
        left join study_rounds s on s.round_id=v.id and s.book_id=v.book_id
        where v.kind='round' and v.book_id=%s
        order by started desc,v.id,s.owner
    """,
        (book,),
    )
    return jsonify(rounds=rows)


@bp.delete("/api/study/<any(excerpt,media):kind>/<uuid:key>")
@web_required
def erase(kind, key):
    if not request.is_json or request.json.get("confirm") != str(key):
        return jsonify(error="confirmation_required"), 400

    def referenced(c, value, exclude=None):
        return c.execute(
            """select 1 from study_versions where id is distinct from %s::uuid
            and (parent=%s or strpos(lower(data::text),%s)>0) limit 1""",
            (exclude, value, str(value)),
        ).fetchone()

    candidates = {key}
    if kind == "excerpt":
        with db.transaction() as c:
            c.execute("lock table study_versions in share row exclusive mode")
            versions = c.execute(
                "select version,data->>'output' as output from study_versions where id=%s and kind='excerpt' order by version desc",
                (key,),
            ).fetchall()
            if not versions or versions[0]["version"] != request.json.get("version"):
                return jsonify(error="version_conflict"), 409
            if referenced(c, key, key):
                return jsonify(error="in_use"), 409
            candidates = {uid(v["output"]) for v in versions if v["output"]}
            c.execute(
                "delete from study_versions where kind='excerpt' and id=%s", (key,)
            )
    # After committing the explicit removal, recheck each output. If storage
    # fails it remains visible as an unattached image for an explicit retry.
    removed = 0
    for value in candidates:
        with db.transaction() as c:
            c.execute("lock table study_versions in share row exclusive mode")
            row = c.execute(
                "select object_path,mime from study_media where id=%s for update",
                (value,),
            ).fetchone()
            if referenced(c, value):
                if kind == "media":
                    return jsonify(error="in_use"), 409
                continue
            if (
                not row
                or row["object_path"] != f"study/{value}"
                or not row["mime"].startswith("image/")
            ):
                raise ValueError
            try:
                storage.delete_objects([row["object_path"]])
            except storage.ObjectStorageError:
                return jsonify(error="cleanup_pending", removed=removed), 502
            c.execute("delete from study_media where id=%s", (value,))
            removed += 1
    return jsonify(removed=removed, retained=len(candidates) - removed)
