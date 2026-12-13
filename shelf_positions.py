"""Resolve shelf positions independently of the legacy coverage and completion API."""

from uuid import UUID

import database as db


def _offset(html, checkpoint, owner):
    from reading import _chapter_blocks, _chunk_chapter_blocks

    blocks = _chapter_blocks(html)
    starts = {}
    size = 0
    for block in blocks:
        starts[block["block_id"]] = size
        size += len(block["text"])
    if not size:
        return None
    if owner == "user":
        position = checkpoint.get("position") or {}
        key = position.get("block_id")
        if key not in starts:
            return None
        block = next(b for b in blocks if b["block_id"] == key)
        offset = position.get("char_offset", 0)
        if not 0 <= offset <= len(block["text"]):
            return None
        return (starts[key] + offset) / size
    index = checkpoint.get("chunk_index")
    if index is None:
        return None
    chunks = _chunk_chapter_blocks(blocks)
    if not 0 <= index < len(chunks):
        return None
    parts = chunks[index]["blocks"]
    key = checkpoint.get("last_block_id")
    part = (
        next((p for p in reversed(parts) if p["block_id"] == key), None)
        if key
        else parts[-1]
    )
    if not part:
        return None
    return (starts[part["block_id"]] + part["end_offset"]) / size


def current_positions(rows):
    """Latest saved checkpoint per owner wins. Never borrow a partner's round."""
    by_book = {r["id"]: r for r in rows}
    if not by_book:
        return
    active = {}
    for row in rows:
        book = row["id"]
        for owner in ("user", "xiaxia"):
            active[book, owner] = {
                "round_id": None,
                "at": row.pop(owner + "_at"),
                "checkpoint": row.pop(owner + "_checkpoint"),
                "finished": bool(row[owner + "_completed_at"]),
            }
    # Later edits to a title, review or letter must not change the active round.
    for r in db.fetch_all("""
        with latest as (
            select distinct on (id) id, book_id, data, archived, author
            from study_versions where kind='round' order by id, version desc
        )
        select distinct on (v.book_id, who.name)
            v.book_id, who.name as owner, v.id as round_id,
            coalesce(s.updated_at, first.created_at) as at,
            s.progress, s.publication, s.finished_at, s.completed
        from latest v join study_versions first on first.id=v.id and first.version=1
        cross join (values ('user'), ('xiaxia')) who(name)
        left join study_rounds s on s.round_id=v.id and s.book_id=v.book_id and s.owner=who.name
        where not v.archived and (v.author=who.name or (v.data->'shared'='true'::jsonb and s.owner is not null))
        order by v.book_id, who.name, at desc, v.id
    """):
        key = r["book_id"], r["owner"]
        default = active.get(key)
        if not default or default["at"] and default["at"] >= r["at"]:
            continue
        progress, publication = r["progress"], r["publication"]
        if progress and publication:
            # Legacy rounds containing both formats have no per-format timestamp.
            cp = next((p for p in (publication, progress) if p.get("_latest")), {})
        else:
            cp = progress or publication or {}
        active[key] = {
            "round_id": r["round_id"],
            "at": r["at"],
            "checkpoint": cp,
            "finished": bool(r["finished_at"]),
            "completed": r["completed"] or [],
        }

    ids = [
        UUID(str(v["checkpoint"]["chapter_id"]))
        for v in active.values()
        if v["checkpoint"].get("chapter_id") and "progression" not in v["checkpoint"]
    ]
    chapters = {}
    if ids:
        chapters = {
            str(c["id"]): c
            for c in db.fetch_all(
                """
            with weights as (
                select id, book_id, length(content_text) as n,
                    sum(length(content_text)) over(partition by book_id order by chapter_index) as ending,
                    sum(length(content_text)) over(partition by book_id) as total
                from chapters where book_id=any(%s)
            )
            select w.*,c.title,c.content_html from weights w join chapters c using (id)
            where w.id=any(%s)
        """,
                (list(by_book), ids),
            )
        }
    for (book, owner), candidate in active.items():
        row = by_book[book]
        cp = candidate["checkpoint"]
        chapter = chapters.get(str(cp.get("chapter_id")))
        fraction = cp.get("progression")
        basis = "publication" if fraction is not None else None
        title = None
        if chapter and chapter["book_id"] == book:
            title = chapter["title"]
            if chapter["total"] and candidate["at"]:
                relative = _offset(chapter["content_html"], cp, owner)
                if chapter["id"] in candidate.get("completed", []) or cp.get(
                    "chapter_completed"
                ):
                    relative = 1.0
                if relative is not None:
                    fraction = (
                        chapter["ending"] - chapter["n"] + relative * chapter["n"]
                    ) / chapter["total"]
                    basis = "block" if owner == "user" else "chunk"
                elif not (
                    cp.get("last_block_id") or cp.get("position", {}).get("block_id")
                ):
                    fraction = (chapter["ending"] - chapter["n"]) / chapter["total"]
                    basis = "chapter"
        row.setdefault("current", {})[owner] = {
            "round_id": candidate["round_id"],
            "fraction": fraction,
            "basis": basis,
            "chapter": title,
            "finished": candidate["finished"],
            "updated_at": candidate["at"].isoformat() if candidate["at"] else None,
        }
