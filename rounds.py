"""Additional reading rounds. Null round continues using V2 unchanged."""

from uuid import UUID
from flask import request, jsonify, abort
from psycopg.types.json import Jsonb
import database as db
from auth import api_or_session_required
from study import bp, actor, LATEST


def check_round(c, key, book, who):
    r = c.execute(
        f"select author,data from {LATEST} where kind='round' and id=%s and book_id=%s and not archived",
        (key, book),
    ).fetchone()
    if not r or (r["author"] != who and r["data"].get("shared") is not True):
        abort(403, description="round_unavailable")


def checkpoint(book, who, data, field="progress", chapter=None):
    key = request.args.get("round", type=UUID)
    if not key:
        return jsonify(error="invalid_round"), 400
    if field == "publication":
        from reading import _publication_chapter_id

        resolved = _publication_chapter_id(book, data["locator"])
        data["chapter_id"] = str(resolved) if resolved else None
    with db.transaction() as c:
        check_round(c, key, book, who)
        c.execute(
            "insert into study_rounds(round_id,owner,book_id) values(%s,%s,%s) on conflict do nothing",
            (key, who, book),
        )
        other = "publication" if field == "progress" else "progress"
        c.execute(
            f"update study_rounds set {field}=%s, {other}={other}-'_latest'::text, updated_at=now() where round_id=%s and owner=%s",
            (Jsonb({**data, "_latest": True}), key, who),
        )
        if chapter:
            finish(c, key, who, book, chapter)
    return jsonify(progress=data, round_id=key)


def finish(c, key, who, book, chapter):
    if not c.execute(
        "select 1 from chapters where id=%s and book_id=%s", (chapter, book)
    ).fetchone():
        abort(400)
    c.execute(
        """update study_rounds set completed=array_append(completed,%s),updated_at=now()
                 where round_id=%s and owner=%s and not (%s=any(completed))""",
        (chapter, key, who, chapter),
    )
    c.execute(
        """update study_rounds r set finished_at=coalesce(finished_at,now())
                 where round_id=%s and owner=%s and cardinality(completed)>0 and not exists
                 (select 1 from chapters ch where ch.book_id=r.book_id and not(ch.id=any(r.completed)))""",
        (key, who),
    )


@bp.post("/api/study/round")
@api_or_session_required
def memory():
    p = request.json
    who = actor()
    key, book = UUID(str(p["round_id"])), UUID(str(p["book_id"]))
    with db.transaction() as c:
        c.execute("select pg_advisory_xact_lock(hashtextextended(%s,1))", (str(key),))
        check_round(c, key, book, who)
        if p.get("chapter_id") and who == "user":
            row = c.execute(
                "select progress,publication from study_rounds where round_id=%s and owner='user'",
                (key,),
            ).fetchone()
            field = "publication" if p.get("publication") is True else "progress"
            if not row or (row[field] or {}).get("chapter_id") != p["chapter_id"]:
                return jsonify(error="save_chapter_first"), 409
            finish(c, key, who, book, UUID(p["chapter_id"]))

        def rows():
            return c.execute(
                "select * from study_rounds where round_id=%s", (key,)
            ).fetchall()

        states = rows()
        both = len(states) == 2 and all(r["finished_at"] for r in states)
        revealed = both and all(r["reflection"] for r in states)
        if p.get("reflection"):
            if revealed or not any(
                r["owner"] == who and r["finished_at"] for r in states
            ):
                return jsonify(error="reflection_locked"), 409
            rating = int(p["rating"])
            if not 1 <= rating <= 5:
                raise ValueError
            c.execute(
                "update study_rounds set reflection=%s,rating=%s where round_id=%s and owner=%s",
                (str(p["reflection"]), rating, key, who),
            )
        if p.get("letter"):
            if not revealed or any(r["owner"] == who and r["letter"] for r in states):
                return jsonify(error="letter_locked"), 409
            c.execute(
                "update study_rounds set letter=%s where round_id=%s and owner=%s",
                (str(p["letter"]), key, who),
            )
        states = rows()
        revealed = both and all(r["reflection"] for r in states)
        for r in states:
            if r["owner"] != who and not revealed:
                for field in ("reflection", "rating", "letter"):
                    r.pop(field, None)
        ids = c.execute(
            "select trace_id from study_trace_rounds where round_id=%s", (key,)
        ).fetchall()
    return jsonify(
        states=states,
        shared_completed=bool(both),
        revealed=bool(revealed),
        trace_ids=[r["trace_id"] for r in ids],
    )
