"""Export the additive API document from the live MCP signatures, leaving V2 pinned."""

import asyncio
import sys
from pathlib import Path
import json
import yaml

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
from mcp_app import reading_mcp

tools = asyncio.run(reading_mcp.list_tools())
schemas = {t.name: t.input_schema for t in tools}
(root / "mcp-tools.json").write_text(
    json.dumps(
        {
            t.name: {"description": t.description, "input": t.input_schema}
            for t in tools
        },
        ensure_ascii=False,
        indent=2,
    )
    + "\n",
    encoding="utf8",
)
spec = {
    "openapi": "3.1.0",
    "info": {"title": "Reading House V3 additions", "version": "3.0.0-preview"},
    "security": [{"bearer": []}],
    "components": {"securitySchemes": {"bearer": {"type": "http", "scheme": "bearer"}}},
    "paths": {},
}
for method, path, name in [
    ("get", "/api/study", "listStudy"),
    ("post", "/api/study", "saveStudy"),
    ("get", "/api/study/media", "listStudyMedia"),
    ("post", "/api/study/media", "uploadStudyMedia"),
    ("get", "/api/study/progress", "getPairProgress"),
    ("post", "/api/study/round", "readingRound"),
    ("get", "/api/xiaxia/books/{book_id}/back-cover", "getBackCover"),
    ("put", "/api/xiaxia/books/{book_id}/reflection", "writeReflection"),
    ("put", "/api/xiaxia/books/{book_id}/letter", "writeReadingLetter"),
    ("post", "/api/ai/progress", "saveRoundProgress"),
]:
    schema = schemas[name]
    if name == "saveRoundProgress":
        schema = schema["$defs"]["AiProgressInput"]
    op = {
        "operationId": name,
        "description": next(t.description for t in tools if t.name == name),
        "responses": {
            "200": {"description": "JSON result"},
            "400": {"description": "Invalid input"},
            "401": {"description": "Missing bearer"},
            "409": {"description": "Conflict or locked"},
        },
    }
    params = []
    if name == "saveRoundProgress":
        params.append(
            dict(
                name="round",
                required=True,
                schema={"type": "string", "format": "uuid"},
                **{"in": "query"},
            )
        )
    props = {}
    for k, v in schema["properties"].items():
        if "{" + k + "}" in path or method == "get":
            params.append(
                dict(
                    name=k,
                    required=k in schema.get("required", []),
                    schema=v,
                    **{"in": "path" if "{" + k + "}" in path else "query"},
                )
            )
        else:
            props[k] = v
    if params:
        op["parameters"] = params
    if props:
        body = {
            "type": "object",
            "properties": props,
            "required": [k for k in schema.get("required", []) if k in props],
        }
        op["requestBody"] = {
            "required": True,
            "content": {"application/json": {"schema": body}},
        }
    spec["paths"].setdefault(path, {})[method] = op
(root / "openapi-v3.yaml").write_text(
    yaml.safe_dump(spec, sort_keys=False, allow_unicode=True), encoding="utf8"
)
