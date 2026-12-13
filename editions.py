# Based on the supplied R2 工作室/reference/render.py. All geometry in design pixels.
import io, json, functools
from pathlib import Path
from PIL import Image as I, ImageDraw, ImageFont, ImageOps
import regex
from r2_assets import asset

Q = Path(__file__).parent / "static/editions"
conf = json.loads((Q / "templates.json").read_text(encoding="utf8"))
ink = "#302f29"
sage = "#38594f"
rose = "#994e48"
muted = "#716b60"
paper = "#faf6ed"


def box(im, x, y, w, h, c, r=0, o=None, b=1):
    ImageDraw.Draw(im).rounded_rectangle(
        (x, y, x + w - 1, y + h - 1), radius=r, fill=c, outline=o, width=b
    )


@functools.lru_cache(32)
def font(n, t):
    return ImageFont.truetype(
        str(Q.parents[1] / "fonts" / ("serif.otf" if t in (1, 3, 4) else "sans.otf")), n
    )


def lines(value, width, size, t=1):
    face = font(size, t)
    result = []
    if not value:
        return []
    for paragraph in value.split("\n"):
        row = []
        used = 0
        for ch in regex.findall(r"\X", paragraph):
            w = face.getlength(ch)
            if row and used + w > width:
                last = (
                    row.pop()
                    if len(row) > 1
                    and (ch in "，。！？、）」》』；：,.!?" or row[-1] in "（「《『")
                    else ""
                )
                result.append("".join(row))
                row = [last] if last else []
                used = face.getlength(last)
            row.append(ch)
            used += w
        result.append("".join(row))
    return result


def render(key, text, photo, book, author, date, comments, tint):
    c = conf[key]
    p = c["pad"]
    s = 1
    fam = c["family"]
    y0 = c["top"]
    n = c["sizes"][sum(len(text) > a for a in c["threshold"])]
    lh = round(n * c["leading"])
    if len(text) + sum(len(a[1]) for a in comments) > 20000:
        raise ValueError("请分段制作")
    rows = lines(text, 1080 - 2 * p, n, c["font"])
    yr, mo, dy = date.split("-")
    duet = key == "duet"
    pair = fam == "pair"
    labels = []
    notes = []
    for who in ["知夏", "张超"]:
        group = [a for a in comments if a[0] == who]
        labels.append(
            ("知夏" if who == "知夏" else "张先生")
            + ("   /   " + group[0][2] if group else "")
        )
        notes.append(
            lines(
                "\n".join(
                    (a[2] + "  " if i else "") + a[1] for i, a in enumerate(group)
                ),
                360 if duet else 684,
                36,
            )
        )
    added = (
        52
        * max(
            0,
            (
                max(map(len, notes)) - 2
                if duet
                else sum(max(0, len(x) - 1) for x in notes)
            ),
        )
        if pair
        else 0
    )
    meta = lines(
        "  ".join(filter(None, [author, "《" + book + "》" if book else ""])),
        1080 - 2 * p - (230 if fam == "photo" else 110),
        37,
    )
    extra = max(0, len(meta) - 1) * 52
    added += extra
    bh = lh * len(rows)
    h = max(c["minH"], y0 + bh + c["tail"] + added)
    if fam == "minimal" and len(text) <= 18:
        h = max(735, y0 + bh + c["tail"] + added)
    if h > 16666:
        raise ValueError("请分段制作")
    fg = paper if key in ["photo", "type"] else ink
    bg = (
        tint
        if tint in ("#ede4ce", "#e0e7da", "#f0dfdc", "#d7dfe0") and key != "type"
        else c["paper"]
    )
    im = I.new("RGB", (1080, h), bg)

    def T(x, y, v, f=34, col=fg, t=1, a="lm"):
        ImageDraw.Draw(im).text((x, y), v, font=font(f, t), fill=col, anchor=a)

    def credit(x, y, f, col, a="lm"):
        for j, v in enumerate(meta):
            T(x, y - extra + j * 52, v, f, col, 1, a)

    def L(x, y, w, h=2, c=ink):
        box(im, x, y, w, h, c)

    def pic(path, x, y, w, b):
        with I.open(path) as src:
            im.paste(ImageOps.fit(src.convert("RGB"), (w, b)), (x, y))

    def seal(x, y):

        box(im, x * s, y * s, 70 * s, 70 * s, "#a34330", 7 * s)
        for j, a in enumerate("共讀小屋"):
            T(x + 18 + j % 2 * 33, y + 17 + j // 2 * 34, a, 28, paper, 3, "mm")

    yy = y0 + (h - y0 - bh - c["tail"] - added) // 2
    if fam == "letter":
        if key == "letter":
            for inc in [0, 8]:
                box(
                    im,
                    (61 + inc) * s,
                    (57 + inc) * s,
                    (958 - 2 * inc) * s,
                    (h - 114 - 2 * inc) * s,
                    None,
                    0,
                    "#857556",
                    s * (3 if not inc else 1),
                )
            T(p, 156, "共  讀  書  笺", 36, ink, 3)
            T(1080 - p, 156, date.replace("-", "   ·   "), 31, rose, 4, "rm")
            L(p, 222, 1080 - p * 2, 2, "#b2a184")
            for j in range(len(rows)):
                L(p, yy + lh * (j + 1), 1080 - 2 * p, 1, "#d8c8a8")
        else:
            L(0, 0, 62, h, "#304744")
            L(84, 0, 2, h, "#83918a")
            for j in range(5):
                pos = round(90 + j * (h - 180) / 4)
                L(0, pos, 47, 4, "#d9c9a8")
                box(im, 44 * s, (pos - 6) * s, 14 * s, 14 * s, ink, 7 * s)
            for i, z in enumerate("共讀藏本"):
                T(980, 105 + 45 * i, z, 33, sage, 3, "mm")
            T(p, 112, date.replace("-", " / "), 32, muted, 4)
        credit(1080 - p - 100, h - 159, 37, ink, "rm")
        seal(1080 - p - 70, h - 195)
    elif fam == "calendar":
        if key == "calendar":
            pic(io.BytesIO(asset("editions/ginkgo.png")), 0, 0, 1080, 480)
            L(69, 395, 251, 239, c=bg)
            T(190, 514, dy, 178, rose, 4, "mm")
            T(369, 553, yr + "   /   " + mo, 57, sage, 4)
            T(982, 566, "共 读 日 历", 29, ink, 1, "rm")
            L(p, 642, 1080 - 2 * p, 2, "#bfb39e")
        else:
            T(p, 176, mo + " / " + dy, 135, sage, 4)
            T(964, 191, yr + "    共读手历", 35, ink, 1, "rm")
            L(p, 278, 848, 2, sage)
            pic(io.BytesIO(asset("editions/fog.jpg")), 0, h - 339, 1080, 339)
        credit(p, h - (90 if key == "calendar" else 391), 33, sage)
    elif fam == "photo":
        path = io.BytesIO(photo) if photo else io.BytesIO(asset("editions/lake.jpg"))
        if key == "photo":
            pic(path, 0, 0, 1080, h)
            yy = h - bh - 197 - extra
            # Use the brightest channel in the text area as a conservative
            # bound on luminance. Keep every channel <= 106 under paper text.
            zone = im.crop((p, yy - 32, 1080 - p, h))
            peak = max(hi for lo, hi in zone.getextrema())
            del zone
            opacity = max(
                90, min(205, round(255 * (peak - 106) / max(1, peak - 35)) + 4)
            )
            mask = I.new("L", (1, h))
            mask.putdata(
                [
                    min(opacity, max(0, round((y - yy + 460) * opacity / 428)))
                    for y in range(h)
                ]
            )
            im.paste("#0c1a23", (0, 0, 1080, h), mask.resize(im.size))
            L(p, yy - 30, 87, 3, fg)
        else:
            pic(path, 67, 67, 946, 598)
        credit(p, h - 95, 33, fg)
        T(1080 - p, h - 95, date, 30, fg, 4, "rm")
    elif pair:
        T(p, 104, "共 读  ·  两 人", 30, sage, 3)
        T(1080 - p, 104, date, 31, sage, 4, "rm")
        credit(1080 - p, yy + bh + 54 + extra, 32, muted, "rm")
        if duet:
            start = h - 334 - added + extra
            L(540, start - 20, 2, h - start - 78, "#b1c3bc")
        else:
            start = h - 363 - added + extra
            L(p, start - 64, 1080 - 2 * p, 2, "#ccbdac")
        for i, note in enumerate(notes):
            if not note:
                continue
            x = p + (479 if duet and i else 0)
            right = not duet and i
            al = "rm" if right else "lm"
            xx = 1080 - p if right else x
            T(xx, start, labels[i], 29, [rose, sage][i], 2, al)
            for j, v in enumerate(note):
                T(
                    xx,
                    start + 61 + 52 * j,
                    v,
                    36,
                    [rose, sage][i],
                    1 if i == 0 else 0,
                    al,
                )
            if not duet:
                start += 163 + 52 * max(0, len(note) - 1)
    else:
        if key == "minimal":
            T(p, 96, "R E A D I N G    H O U S E", 25, ink, 4)
            L(p, 154, 94, 10, rose)
            T(1080 - p, 96, date, 26, muted, 4, "rm")
            L(p, h - 173 - extra, 1080 - 2 * p, 2, ink)
        else:
            T(p, 106, "“", 168, "#efb68c", 4)
            T(1080 - p, 87, "Nº  " + mo + dy, 36, paper, 4, "rm")
            L(p, h - 182 - extra, 132, 6, "#ecb28f")
        credit(p, h - 103, 35, fg)
    for j, row in enumerate(rows):
        T(p, yy + lh * (j + 0.5), row, n, fg, c["font"])
    out = io.BytesIO()
    im.save(out, "PNG")
    return out.getvalue()
