"""Inspect missing native covers. Dry by default. Use only after private backups."""

import argparse
import hashlib
import sys
import tempfile
from pathlib import Path
from zipfile import ZipFile
from uuid import uuid4

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import app
import database as db
import storage
from epub_parser import inspect_epub_publication_path
from source_first import MAX_COVER_BYTES


def inspect(book, apply=False):
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "source.epub"
        storage.download_to_file(book["source_object_path"], path)
        with path.open("rb") as f:
            if hashlib.file_digest(f, "sha256").hexdigest() != book["source_sha256"]:
                return "hash_mismatch"
        meta = inspect_epub_publication_path("source.epub", path)
        if not meta.cover_archive_path or not meta.cover_asset_path:
            return "no_declared_cover"
        if meta.cover_byte_size > MAX_COVER_BYTES:
            return "oversize"
        with ZipFile(path) as z:
            raw = z.read(meta.cover_archive_path)
        from io import BytesIO

        with Image.open(BytesIO(raw), formats=("JPEG", "PNG", "WEBP", "GIF")) as image:
            mime = Image.MIME[image.format]
            image.verify()
        if not apply:
            return "recoverable"
        key = book["id"]
        with db.transaction() as conn:
            current = conn.execute(
                "select cover_asset_path,source_sha256 from books where id=%s for update",
                (key,),
            ).fetchone()
            if (
                not current
                or current["cover_asset_path"]
                or current["source_sha256"] != book["source_sha256"]
            ):
                return "unchanged"
            old = conn.execute(
                "select object_path from book_assets where book_id=%s and asset_path=%s",
                (key, meta.cover_asset_path),
            ).fetchone()
            if old:
                if storage.download_bytes(old["object_path"]) != raw:
                    return "asset_conflict"
            else:
                obj = f"books/{key}/cover/{uuid4()}"
                storage.upload_bytes(obj, raw, mime)
                conn.execute(
                    """insert into book_assets(book_id,asset_path,object_path,media_type,byte_size)
                             values(%s,%s,%s,%s,%s)""",
                    (key, meta.cover_asset_path, obj, mime, len(raw)),
                )
            conn.execute(
                "update books set cover_asset_path=%s where id=%s",
                (meta.cover_asset_path, key),
            )
        return "linked"


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    with app.app_context():
        for book in db.fetch_all(
            "select id,source_object_path,source_sha256 from books where format='epub' and cover_asset_path is null order by id"
        ):
            try:
                print(book["id"], inspect(book, args.apply))
            except Exception as exc:
                print(book["id"], type(exc).__name__)
