"""One-shot server-side snapshot of Reading House only. No HTTP endpoints."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
import tempfile
import time
import zipfile

import psycopg
import storage

TABLES = """books book_assets chapters reading_progress publication_reading_progress
annotations annotation_replies xiaxia_thoughts thought_user_replies
xiaxia_thought_candidates reading_operation_log ai_reading_state book_memory_state
ai_chapter_completions book_reflections reading_letters reading_memory_events""".split()
BASE = "private-backup/pre-study-v3/"
BUCKET = os.environ["SUPABASE_STORAGE_BUCKET"]


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def backup():
    with psycopg.connect(os.environ["DATABASE_URL"], prepare_threshold=None) as conn:
        conn.execute("set transaction isolation level repeatable read, read only")
        if conn.execute("select public from storage.buckets where id=%s", (BUCKET,)).fetchone() != (False,):
            raise ValueError("bucket")
        def exists(path):
            return conn.execute("select 1 from storage.objects where bucket_id=%s and name=%s", (BUCKET, path)).fetchone()
        if exists(BASE+"verified.json"):
            return
        objects = dict(conn.execute("select name,(metadata->>'size')::bigint from storage.objects where bucket_id=%s and name like 'books/%%'", (BUCKET,)).fetchall())
        required = dict(conn.execute("""select object_path, null from book_assets
            union all select source_object_path,source_sha256 from books
            union all select locator_bridge_object_path,locator_bridge_sha256 from books
            where locator_bridge_object_path is not null""").fetchall())
        if not objects or not required.keys() <= objects.keys():
            raise ValueError("storage links")
        with tempfile.TemporaryFile() as file:
            manifest = {}
            with zipfile.ZipFile(file, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
                for table in TABLES:
                    rows = conn.execute(f"select row_to_json(t)::text from public.{table} t").fetchall()
                    raw = b''.join(row[0].encode()+b'\n' for row in rows)
                    archive.writestr('tables/'+table+'.jsonl', raw)
                    manifest[table] = [len(rows), digest(raw)]
                conn.commit()
                def fetch(name):
                    for i in range(3):
                        try:
                            data = storage.download_bytes(name)
                            if len(data) == objects[name] and (not required.get(name) or digest(data) == required[name]):
                                return name, data
                        except storage.ObjectStorageError:
                            time.sleep(1+i)
                    raise ValueError("readback")
                with ThreadPoolExecutor(5) as pool:
                    names = sorted(objects)
                    for offset in range(0,len(names),10):
                        for name, data in pool.map(fetch, names[offset:offset+10]):
                            key = digest(name.encode())
                            archive.writestr("files/"+key, data, compress_type=zipfile.ZIP_STORED)
                            manifest[key] = [name, digest(data)]
                archive.writestr("manifest.json", json.dumps(manifest))
            file.seek(0)
            raw = file.read()
            checksum = digest(raw)
            path = BASE+checksum+".zip"
            if not exists(path):
                storage.upload_bytes(path, raw, "application/zip")
            del raw
            data = storage.download_bytes(path)
            if digest(data) != checksum:
                raise ValueError("archive")
            import io
            with zipfile.ZipFile(io.BytesIO(data)) as saved:
                if saved.testzip() or json.loads(saved.read("manifest.json")) != manifest:
                    raise ValueError("integrity")
                for table in TABLES:
                    rows = saved.read("tables/"+table+".jsonl")
                    if [len(rows.splitlines()),digest(rows)] != manifest[table]:
                        raise ValueError("rows")
            storage.upload_bytes(BASE+"verified.json",json.dumps(dict(sha256=checksum, objects=len(objects))).encode(),"application/json")


def run():
    try:
        backup()
        print("Private reading archive verified", flush=True)
    except Exception as exc:
        print("Private reading archive failed",type(exc).__name__, flush=True)

