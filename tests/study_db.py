"""Prepare an empty disposable namespace in the hard-coded loopback test cluster."""

from pathlib import Path
from uuid import uuid4
import os

import psycopg

ROOT = Path(__file__).resolve().parents[1]
LOCAL = "postgresql://postgres@127.0.0.1:55549/postgres"


def create_fixture():
    if os.environ.get("STUDY_TEST_DB") != LOCAL:
        raise RuntimeError("Use the dedicated localhost integration cluster")
    namespace = "fixture_" + uuid4().hex
    url = LOCAL + "?options=-csearch_path%3D" + namespace
    schema = (ROOT / "schema.sql").read_text(encoding="utf8")
    tables = schema[schema.index("create table if not exists books") :]
    with psycopg.connect(url, autocommit=True) as conn:
        conn.execute("create schema " + namespace)
        conn.execute("begin;" + tables)
        conn.execute(
            (ROOT / "migrations/20261212134806_v3_study.sql").read_text(encoding="utf8")
        )
    return url
