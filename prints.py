"""Private illustrated editions. Geometry is in 1080 units, output is 1440px."""

from functools import lru_cache
from pathlib import Path
import io
import json
import math

import regex
from PIL import Image, ImageChops, ImageDraw, ImageFont, ImageOps

import r2_assets

ROOT = Path(__file__).parent
HASHES = json.loads((ROOT / "prints.json").read_text())
TITLES = dict(
    tide="星河夜车",
    mist="空山",
    garden="石榴花笺",
    orchard="在花园里",
    cape="风从海上来",
    home="灯下对读",
    iris="鸢尾手记",
    snow="雪野",
    hare="草间小志",
)
PHOTOS = {"original": "原幅", "mount": "留白"}
CLOSE = "，。？！、：；）”’》〉】〕…—,.!?:;]」』％～"
OPEN = "（《“‘〈【〔「『("
for name, digest in HASHES.items():
    r2_assets.DIGESTS["prints/" + name] = digest


class TooLong(ValueError):
    pass


def display_text(original, lines):
    """Only permit line breaks at identical text boundaries. Never substitute the anchor."""
    if not isinstance(lines, str) or len(lines) > 40000:
        return original
    lines = lines.replace("\r\n", "\n").replace("\r", "\n").strip()
    norm = lambda s: regex.sub(r"[ \t\xa0]*\n+[ \t\xa0]*", "", s)
    if "\n" in lines and norm(lines) == norm(original):
        return lines
    if "\n" in lines and regex.sub(r"\s+", " ", lines) == regex.sub(
        r"\s+", " ", original.strip()
    ):
        return lines
    return original


@lru_cache(maxsize=48)
def font(px, sans):
    return ImageFont.truetype(
        str(ROOT / "fonts" / ("sans.otf" if sans else "serif.otf")), px
    )


@lru_cache(maxsize=12000)
def advance(ch, z, sans):
    return font(z, sans).getlength(ch)


def chars(s):
    return regex.findall(r"\X", s)


def wrap(text, width, z, spacing=2, sans=False):
    for line in text.split("\n"):
        a = chars(line)
        if not a:
            yield ""
        i = 0
        while i < len(a):
            j, w = i, -spacing
            while j < len(a):
                w += advance(a[j], z, sans) + spacing
                if w > width and j > i:
                    break
                j += 1
            if j < len(a):
                end = j
                while j > i + 1:
                    word = all(g.isascii() and g.isalnum() for g in a[j - 1 : j + 1])
                    orphan = (
                        len(a) - j < min(5, math.ceil((end - i) * 0.29)) and j > i + 3
                    )
                    if not (word or orphan or a[j] in CLOSE or a[j - 1] in OPEN):
                        break
                    j -= 1
                if j == i + 1 and end > j:
                    j = end
                    while j > i + 1 and (a[j] in CLOSE or a[j - 1] in OPEN):
                        j -= 1
            yield "".join(a[i:j])
            i = j


class Block:
    def __init__(self, text, width, z, spacing=2, leading=None, sans=False):
        self.z, self.spacing, self.sans = z, spacing, sans
        self.rows = []
        step = leading or round(z * 1.8)
        y = 0
        for paragraph in text.split("\n"):
            for line in wrap(paragraph, width, z, spacing, sans):
                if line:
                    self.rows.append((line, y))
                y += step if line else step * 0.57
            if len(paragraph) > 32:
                y += step * 0.36
        self.h = self.rows[-1][1] + z if self.rows else 0


@lru_cache(maxsize=9)
def small_art(key):
    with Image.open(io.BytesIO(r2_assets.asset("prints/" + key))) as im:
        return im.convert("RGB").resize(
            (270, round(im.height * 270 / im.width)), Image.Resampling.LANCZOS
        )


def illustration(key, photo, small):
    if key in PHOTOS:
        if not photo:
            raise ValueError
        with Image.open(io.BytesIO(photo), formats=("PNG","JPEG")) as src:
            return src.convert("RGB")
    if small:
        return small_art(key)
    with Image.open(io.BytesIO(r2_assets.asset("prints/" + key))) as im:
        return im.convert("RGB")


def compose(key, text, title, author, photo=None, comments=(), small=False):
    if key not in TITLES and key not in PHOTOS:
        raise ValueError
    if len(text) + sum(len(r[1]) for r in comments) > 20000:
        raise TooLong
    scale = 0.25 if small else 4 / 3

    def u(x):
        return round(x * scale)

    def board(h, paper):
        if h > 9375:
            raise TooLong
        return Image.new("RGB", (u(1080), math.ceil(h * scale)), paper)

    def pen(x, y, s, z, color, align="left", spacing=2, sans=False):
        a = chars(s)
        sizes = [advance(g, z, sans) + spacing for g in a]
        x -= (sum(sizes) - spacing) * {"left": 0, "right": 1, "center": 0.5}[align]
        draw = ImageDraw.Draw(canvas)
        f = font(u(z), sans)
        for g, w in zip(a, sizes):
            draw.text((u(x), u(y + z * 0.87)), g, font=f, fill=color, anchor="ls")
            x += w

    def paint(b, x, y, col, align="left"):
        for s, dy in b.rows:
            pen(x, y + dy, s, b.z, col, align, b.spacing, b.sans)

    def line(x, y, w, col):
        ImageDraw.Draw(canvas).line(
            (u(x), u(y), u(x + w), u(y)), fill=col, width=max(1, u(2))
        )

    def frame(x, y, w, multiply=False):
        size = (max(1, u(w)), max(1, u(w * art.height / art.width)))
        pic = art.resize(size, Image.Resampling.LANCZOS)
        if multiply:
            pic = ImageChops.multiply(
                pic, canvas.crop((u(x), u(y), u(x) + size[0], u(y) + size[1]))
            )
        canvas.paste(pic, (u(x), u(y)))

    def extend(h, start, end):
        """Reflect only a designated band. The two ends keep their native aspect."""
        im = art.resize((u(1080), u(ih)), Image.Resampling.LANCZOS)
        extra = canvas.height - im.height
        if extra <= 0:
            canvas.paste(im)
            return
        mid = u(ih * end)
        canvas.paste(im.crop((0, 0, im.width, mid)))
        stride = max(1, mid - u(ih * start))
        y = mid
        while extra > 1:
            chunk = min(stride, extra // 2)
            strip = im.crop((0, mid - chunk, im.width, mid))
            canvas.paste(ImageOps.flip(strip), (0, y))
            canvas.paste(strip, (0, y + chunk))
            extra -= chunk * 2
            y += chunk * 2
        if extra:
            canvas.paste(im.crop((0, mid - 1, im.width, mid)), (0, y))
        canvas.paste(im.crop((0, mid, im.width, im.height)), (0, y + extra))

    short = len(chars(text.replace("\n", ""))) <= 26
    long = any(len(chars(s)) > 30 for s in text.split("\n"))
    width, z, spacing = 860, 64 if short else 48 if long else 53, 5 if short else 2
    if key == "garden":
        width, z, spacing = 690, 57 if short else 43 if long else 49, 2
    elif key == "iris":
        width, z, spacing = 506, 56 if short else 46, 2
    elif key == "cape":
        z = 79 if short else 48 if long else 56
    elif key == "home":
        z = 58 if short else 47 if long else 51
    elif key == "hare":
        width, z = 834, 66 if short else 48 if long else 51
    elif key == "orchard":
        width, z = 882, 63 if short else 48 if long else 53
    elif key == "tide" and short:
        z, spacing = 72, 6
    elif key == "snow":
        z = 60 if short else 48 if long else 54
    align = "left" if long or key in ("hare", "cape") else "center"
    x = 540 if align == "center" else (1080 - width) / 2
    b = Block(
        text,
        width,
        z,
        spacing,
        round(z * 1.47) if key == "cape" else None,
        key == "cape",
    )
    credit = Block((f"《{title}》  " if title else "") + author, width, 36, 2, 56)
    group = b.h + 85 + credit.h
    if group > 9375 and key != "iris":
        raise TooLong
    art = illustration(key, photo, small)
    ih = 1080 * art.height / art.width
    verses = text.split("\n")
    if (
        key == "mist"
        and len(title + author) < 8
        and len(verses) <= 6
        and all(regex.fullmatch(r"[\p{Han}，。、！？]{1,10}", v) for v in verses)
    ):
        n = len(verses)
        z = 74 if n < 4 else 68
        h = max(1410, 173 + max(map(len, verses)) * z * 1.22 + ih * 0.86)
        canvas = board(h, "#e6cfac")
        extend(h, 0.04, 0.14)
        x = 601 + (n - 1) * 68
        for i, v in enumerate(verses):
            for j, g in enumerate(v):
                punct = g in CLOSE
                pen(
                    x - i * 136 + 29 * punct,
                    173 + j * z * 1.22 - 34 * punct,
                    g,
                    z,
                    "#262521",
                    "center",
                )
        x, y = x - n * 136 - 23, 203
        for g in title + "　" + author:
            pen(x, y, g, 38, "#594638", "center")
            y += 52
        ImageDraw.Draw(canvas).rectangle(
            (u(x - 24), u(y + 18), u(x + 24), u(y + 105)),
            outline="#9a3828",
            width=max(1, u(3)),
        )
        pen(x, y + 25, "共", 34, "#9a3828", "center")
        pen(x, y + 61, "讀", 34, "#9a3828", "center")
    elif key in ("tide", "mist", "cape"):
        night = key == "tide"
        reserve = ih * dict(tide=0.52, mist=0.86, cape=0.64)[key]
        h = max(1350 if key == "mist" else ih, group + reserve + 238)
        canvas = board(h, "#faf0dc")
        extend(h, 0.04, 0.14 if key == "mist" else 0.28)
        y = (h - reserve - group) / 2
        ink = dict(tide="#fff2ce", cape="#123452", mist="#322e28")[key]
        paint(b, x, y, ink, align)
        if key != "cape":
            line(
                x - (35 if align == "center" else 0),
                y + b.h + 54,
                70,
                "#d3ad69" if night else "#a35738",
            )
        paint(credit, x, y + b.h + 106, "#e2c998" if night else ink, align)
    elif key in ("garden", "snow"):
        garden = key == "garden"
        h = max(ih, group + (ih * 0.35 + 180 if garden else ih * 0.58 + 185))
        canvas = board(h, "#f6ebd5")
        extend(h, 0.32 if garden else 0.55, 0.5 if garden else 0.75)
        y = (h - group) / 2 + (24 if garden else ih * 0.14)
        paint(b, x, y, "#29263a" if garden else "#292a2a", align)
        paint(
            credit,
            540 if garden else x,
            y + b.h + 85,
            "#913825",
            "center" if garden else align,
        )
    elif key == "home":
        notes = []
        for who, col in (("知夏", "#34546a"), ("张超", "#844134")):
            entries = [r[1] for r in comments if r[0] == who and r[1]]
            if entries:
                notes.append((who, col, "\n\n".join(entries)))
        span = 398 if len(notes) == 2 else 860
        cols = [(who, col, Block(s, span, 39, 1, 67)) for who, col, s in notes]
        add = max((n.h + 206 for _, _, n in cols), default=0)
        canvas = board(ih + group + add + 205, "#f8efd9")
        frame(0, 0, 1080)
        paint(b, x, ih + 91, "#362821", align)
        paint(credit, 540, ih + b.h + 163, "#79533a", "center")
        top = ih + group + 169
        for i, (who, col, note) in enumerate(cols):
            x = 105 + i * 468
            line(x, top, span, col)
            pen(
                x,
                top + 30,
                "张先生" if who == "张超" else who,
                34,
                col,
                "left",
                4,
                True,
            )
            paint(note, x, top + 103, "#42372a")
    elif key == "hare":
        h = max(1410, group + 940)
        canvas = board(h, "#f7f4ed")
        pen(123, 101, "FLORA   &   FAUNA", 25, "#545446", "left", 5, True)
        line(123, 162, 834, "#6e7167")
        paint(b, 123, 271, "#221f19")
        paint(credit, 123, 271 + b.h + 85, "#6a5846")
        frame(377, h - 708, 646, True)
    elif key == "iris":
        rest = None
        y = max(295, (ih - group) / 2 + 39)
        if long and b.h > 1300:
            y = 310
            first = [r for r in b.rows if r[1] <= 1180]
            remaining = sum(len(s) for s, _ in first)
            i = 0
            while remaining:
                remaining -= text[i] != "\n"
                i += 1
            rest = Block(text[i:].removeprefix("\n"), 866, z, spacing)
            b.rows = first
        after = 1660 + rest.h if rest else y + b.h
        h = max(ih, after + credit.h + 232)
        canvas = board(h, "#fee5bb")
        frame(0, 0, 1080)
        if h > ih:
            mask = Image.linear_gradient("L").resize((canvas.width, u(244)))
            canvas.paste("#fee5bb", (0, u(ih) - mask.height, canvas.width, u(ih)), mask)
        x = 466 if long else 720
        paint(b, x, y, "#38253a", align)
        if rest:
            paint(rest, 107, 1660, "#38253a")
        paint(
            credit,
            973 if rest else x,
            after + 105,
            "#774a38",
            "right" if rest else align,
        )
    else:
        inset = key == "mount"
        w = min(
            904 if inset else 1080, (1000 if inset else 1270) * art.width / art.height
        )
        top = 88 if inset else 0
        ah = w * art.height / art.width
        h = max(1340, top + ah + group + 218)
        paper, ink, accent = "#fcf5e6", "#2f3b31", "#925337"
        if key in PHOTOS:
            sample = art.resize((32, 32))
            colors = [sample.getpixel((i, j)) for i in range(32) for j in range(32)]
            weights = [0.2 + (max(p) - min(p)) / 80 for p in colors]
            avg = [
                sum(c * w for c, w in zip(channel, weights)) / sum(weights)
                for channel in zip(*colors)
            ]

            def mix(base, f):
                return tuple(round(a * f + b * (1 - f)) for a, b in zip(avg, base))

            paper, ink, accent = (
                mix((255, 254, 248), 0.14),
                mix((20, 20, 18), 0.20),
                mix((32, 29, 24), 0.40),
            )
        canvas = board(h, paper)
        frame((1080 - w) / 2, top, w)
        y = (h + top + ah - group) / 2
        paint(b, x, y, ink, align)
        paint(credit, 1080 - x, y + b.h + 85, accent, "right" if long else align)
    return canvas
