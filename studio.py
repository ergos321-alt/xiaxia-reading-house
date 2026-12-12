"""Deterministic CJK typesetting shared by PNG preview, download and MCP."""

import io
from pathlib import Path
from datetime import datetime, timezone, timedelta
from PIL import Image, ImageDraw, ImageFont, ImageOps, ImageEnhance

FONTS = Path(__file__).parent / "fonts"
THEMES = {
    "古典": "#f2e6d1",
    "日历": "#dce4d9",
    "墨白": "#fafafa",
    "图片": "#eee9dd",
    "共读": "#e6d9d7",
}


def render(text, book, settings, photo=None, notes=()):
    def num(k, default, lo=0, hi=100):
        return min(hi, max(lo, int(settings.get(k, default))))

    theme = settings.get("theme", "古典")
    ink = settings.get("ink", "#38352f")
    size = num("size", 48, 24, 86)
    font = ImageFont.truetype(
        str(FONTS / ("sans.otf" if settings.get("font") == "黑体" else "serif.otf")),
        size,
    )
    small = ImageFont.truetype(str(FONTS / "sans.otf"), 30)
    w = 1440
    spacing = int(size * num("leading", 165, 130, 230) / 100)
    lines = []

    def wrap(value, face, color, step):
        for paragraph in value.split("\n"):
            line, width = "", 0
            for char in paragraph:
                advance = face.getlength(char)
                if width + advance > w - 260:
                    if char in "。；，、：！？）》」』,.!?" and len(line) > 1:
                        tail = line[-1]
                        lines.append((line[:-1], face, color, step))
                        line = tail + char
                        width = face.getlength(line)
                        continue
                    lines.append((line, face, color, step))
                    line, width = "", 0
                line += char
                width += advance
            lines.append((line, face, color, step))

    wrap(text, font, ink, spacing)
    for label, value, color in notes:
        wrap("\n" + label + "　" + value, small, color, 54)
    footer = "　".join(
        str(book[k]) for k in ("title", "author") if settings.get(k, True)
    )
    if footer:
        wrap("\n—— " + footer, small, ink, 50)
    height = sum(row[3] for row in lines)
    calendar = theme == "日历" and settings.get("date", True)
    inset = 500 if calendar else 250
    h = max(
        {"方形": 1440, "横版": 960}.get(settings.get("ratio"), 1920),
        height + inset + 180,
    )
    if h > 8600:
        raise ValueError("too_long")
    paper = Image.new("RGB", (w, h), THEMES[theme])
    if photo:
        with Image.open(io.BytesIO(photo)) as im:
            zoom = num("zoom", 100, 100, 300) / 100
            scale = min(im.width / w, im.height / h) / zoom
            left = int((im.width - w * scale) * num("x", 50) / 100)
            top = int((im.height - h * scale) * num("y", 50) / 100)
            crop = im.resize(
                (w, h),
                Image.Resampling.LANCZOS,
                box=(left, top, left + w * scale, top + h * scale),
            )
            bg = ImageEnhance.Brightness(crop.convert("RGB")).enhance(
                num("brightness", 100, 10, 180) / 100
            )
            paper = Image.blend(paper, bg, num("opacity", 60) / 100)
    draw = ImageDraw.Draw(paper, "RGBA")
    draw.rounded_rectangle(
        (68, 70, w - 68, h - 70),
        12,
        fill=(255, 250, 241, int(num("mask", 32) * 2.55)),
        outline=ink,
        width=2,
    )
    today = datetime.now(timezone(timedelta(hours=8))).date().isoformat()
    if calendar:
        day = ImageFont.truetype(str(FONTS / "serif.otf"), 196)
        draw.text((w / 2, 124), today[-2:], font=day, anchor="mt", fill=ink)
        draw.text(
            (w / 2, 346),
            today[:4] + "  /  " + today[5:7],
            font=small,
            anchor="mt",
            fill=ink,
        )
        draw.line((w / 2 - 52, 422, w / 2 + 52, 422), fill=ink, width=2)
    elif settings.get("date", True):
        draw.text((132, 114), today, font=font if theme == "日历" else small, fill=ink)
    draw.text((w - 132, 136), "共 读 小 屋", font=small, anchor="ra", fill=ink)
    y = inset + int((h - height - inset - 160) * num("position", 50) / 100)
    for line, face, color, step in lines:
        x = {
            "居中": (w - face.getlength(line)) / 2,
            "右": w - 130 - face.getlength(line),
        }.get(settings.get("align"), 130)
        draw.text((x, y), line, font=face, fill=color, anchor="lt")
        y += step
    out = io.BytesIO()
    paper.save(out, "PNG")
    return out.getvalue()
