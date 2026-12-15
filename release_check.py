"""Opt-in read-only deployment check. Only stage names reach logs."""
import io
import os
import time
import json
import httpx
from PIL import Image


def verify(application):
    stage = "session"
    try:
        time.sleep(3)
        web = application.test_client()
        base = "https://localhost"
        login = web.post("/login", base_url=base,
                         data={"password": application.config["PRIVATE_ACCESS_PASSWORD"]})
        if login.status_code != 302 or login.location != "/study":
            raise RuntimeError()

        def get(path):
            res = web.get(path, base_url=base)
            if res.status_code != 200:
                raise RuntimeError()
            return res

        stage = "web"
        for path in ["/study", "/library", "/api/study", "/api/study/progress"]:
            get(path)
        stage = "art"
        for name in ["room.png", "lake.png", "vase.svg"]:
            raw = get("/study/art/"+name).data
            if name.endswith(".png"):
                with Image.open(io.BytesIO(raw)) as image:
                    image.load()
        print("Study check: web and art passed", flush=True)
        stage = "r2"
        from r2_assets import DIGESTS
        for key in DIGESTS:
            if not key.startswith("prints/"):
                get("/study/" + key)
        from editions import render
        for key in ("photo","calendar","almanac"):
            render(key, "R2", None, "", "", "2026-12-14", [], None)
        print("Study check: R2 private layers and PNG passed", flush=True)
        stage = "illustrated editions"
        import prints
        import database
        from reading import _chapter_blocks
        get("/study/prints/rail")
        for key in prints.TITLES:
            prints.compose(key, "清风", "试印", "", small=True)
        print("Study check: nine private illustrations passed", flush=True)
        # Read-only, in process. Never store a proof or log text, IDs or images.
        with application.app_context():
            row = database.fetch_one(
                "select book_id,id,content_html from chapters where content_html<>'' limit 1"
            )
        if row:
            block = next((r for r in _chapter_blocks(row["content_html"]) if r["text"].strip()), None)
            if block:
                ref = dict(chapter_id=str(row["id"]), start_block_id=block["block_id"],
                           end_block_id=block["block_id"], start_offset=0, end_offset=len(block["text"][:32]))
                resp = web.post("/api/study/preview", base_url=base, json={
                    "book_id":str(row["book_id"]), "data":{"source":ref, "style":{"print":"moon"}}
                })
                if resp.status_code != 200 or not resp.headers.get("X-Proof"):
                    raise RuntimeError()
                with Image.open(io.BytesIO(resp.data)) as pic:
                    if pic.width!=1440 or pic.format!="PNG":
                        raise RuntimeError()
                    pic.verify()
                print("Study check: anchored PNG preview passed", flush=True)
        stage = "covers"
        books = get("/api/books").get_json()["books"]
        stage = "life"
        if b"/static/js/life.js" not in get("/study").data:
            raise RuntimeError()
        for kind in ("letter","journal","collection","note","music","excerpt","round"):
            get("/api/study?kind="+kind+"&limit=1")
        for book in books:
            get("/api/study/history/"+str(book["id"]))
        print("Study check: life pages and history passed",flush=True)
        stage = "covers"
        for book in books:
            url = book.get("cover_url")
            if url:
                if not url.startswith("/api/books/"):
                    raise RuntimeError()
                with Image.open(io.BytesIO(get(url).data)) as image:
                    image.load()
        print("Study check: native covers passed", flush=True)
        stage = "mcp"
        with httpx.Client(base_url="http://127.0.0.1:"+str(int(os.environ["PORT"])),
                          trust_env=False, timeout=30, headers={
                              "Authorization": "Bearer "+os.environ["ACTION_API_TOKEN"],
                              "Accept": "application/json, text/event-stream"}) as client:
            def call(method, params):
                req = dict(jsonrpc="2.0",method=method,params=params)
                if method != "notifications/initialized":
                    req["id"] = method
                r = client.post("/mcp", json=req)
                r.raise_for_status()
                if "mcp-session-id" in r.headers:
                    client.headers["mcp-session-id"] = r.headers["mcp-session-id"]
                if "id" in req:
                    return json.loads(next((line[6:] for line in r.text.splitlines()
                                           if line.startswith("data: ")),r.text))["result"]
            call("initialize",dict(protocolVersion="2025-06-18",capabilities={},
                                  clientInfo=dict(name="release-check",version="1")))
            call("notifications/initialized",{})
            tools = call("tools/list",{})["tools"]
            if len(tools) != 29:
                raise RuntimeError()
            result = call("tools/call",dict(name="listStudy",arguments={"limit":1}))
            if result.get("isError") or "items" not in json.loads(result["content"][0]["text"]):
                raise RuntimeError()
        print("Study check: MCP 29 and listStudy passed", flush=True)
    except Exception as exc:
        print("Study check failed",stage,type(exc).__name__,flush=True)
