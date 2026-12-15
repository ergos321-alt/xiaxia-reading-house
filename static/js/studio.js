import { board, rows, face, rule } from "./compose.js?v=5";

// The reference layout is measured once per verified selection, in 1536 units.
export function moon(plan, plate, paper) {
  const scale = 1080 / 1536;
  const c = board(plan.height * scale, "#e9e5de", 1);
  for (let y = 0; y < c.canvas.height; y += 1080)
    c.drawImage(paper, 0, y, 1080, 1080);
  c.scale(scale, scale);
  const [x, y, w] = plan.moon;
  c.drawImage(plate, x, y, w, (w * 4) / 3);
  for (const [text, x, y, z, color, kind, tracking] of plan.lines) {
    c.font =
      kind === "cn"
        ? face(z)
        : (kind === "italic" ? "italic " : "") +
          z +
          'px "Liberation Serif","Times New Roman",serif';
    c.fillStyle = color;
    if (!tracking) c.fillText(text, x, y);
    else {
      let left = x;
      for (const ch of text) {
        c.fillText(ch, left, y);
        left += c.measureText(ch).width + tracking;
      }
    }
  }
  return c.canvas;
}
const sage = "#38594f",
  rose = "#994e48",
  ink = "#302f29",
  paper = "#faf6ed",
  muted = "#716b60";
function fit(c, img, x, y, w, h, zoom = 1, fx = 0.5, fy = 0.5) {
  const s = Math.min(img.width / w, img.height / h) / zoom;
  c.drawImage(
    img,
    (img.width - w * s) * fx,
    (img.height - h * s) * fy,
    w * s,
    h * s,
    x,
    y,
    w,
    h,
  );
}
function text(c, x, y, s, z, color = ink, align = "left", mode = "S") {
  c.font = face(z, mode);
  c.textBaseline = "middle";
  c.textAlign = align;
  c.fillStyle = color;
  c.fillText(s, x, y);
}
let config;
export async function edition(k, d, im, style) {
  if (k === "free") return free(d, im, style);
  config ??= fetch("/static/editions/templates.json?v=5")
    .then((r) => r.json())
    .catch((e) => {
      config = null;
      throw e;
    });
  const q = (await config)[k],
    p = q.pad,
    fam = q.family;
  const z = q.sizes[q.threshold.filter((t) => d.text.length > t).length],
    lh = Math.round(z * q.leading);
  const mode = q.font ? "S" : "H",
    body = rows(d.text, 1080 - 2 * p, z, 0, mode);
  const [year, month, day] = style.day.split("-");
  const duet = k === "duet",
    pair = fam === "pair";
  const notes = ["知夏", "张超"].map((who) => {
    const a = d.notes.filter((n) => n[0] === who);
    return a.length
      ? {
          name: (who === "张超" ? "张先生" : who) + "   /   " + a[0][2],
          lines: rows(
            a.map((n, i) => (i ? n[2] + "  " : "") + n[1]).join("\n"),
            duet ? 360 : 684,
            36,
          ),
        }
      : null;
  });
  const meta = rows(
    [d.author, d.title && "《" + d.title + "》"].filter(Boolean).join("  "),
    1080 - 2 * p - (fam === "photo" ? 230 : 110),
    37,
  );
  const extra = Math.max(0, meta.length - 1) * 52,
    bh = body.length * lh;
  const counts = notes.map((n) => n?.lines.length || 0);
  const added =
    extra +
    (pair
      ? 52 *
        (duet
          ? Math.max(0, Math.max(...counts) - 2)
          : counts.reduce((v, n) => v + Math.max(0, n - 1), 0))
      : 0);
  const h = Math.max(
    fam === "minimal" && d.text.length <= 18 ? 735 : q.minH,
    q.top + bh + q.tail + added,
  );
  const fg = ["photo", "type"].includes(k) ? paper : ink,
    bg = k === "type" ? q.paper : style.tint || q.paper;
  const c = board(h, bg, 1),
    T = (...a) => text(c, ...a),
    L = (...a) => rule(c, ...a);
  const credit = (x, y, n, color, align) =>
    meta.forEach((s, i) => T(x, y - extra + i * 52, s, n, color, align));
  let y = q.top + Math.floor((h - q.top - bh - q.tail - added) / 2);
  if (fam === "letter") {
    if (k === "letter") {
      c.strokeStyle = "#857556";
      for (const b of [61, 71]) {
        c.lineWidth = b === 61 ? 3 : 1;
        c.strokeRect(b, b - 4, 1080 - b * 2, h - 2 * b + 8);
      }
      T(p, 156, "共  讀  書  笺", 36);
      T(1080 - p, 156, style.day.replaceAll("-", "   ·   "), 31, rose, "right");
      L(p, 222, 1080 - 2 * p, 2, "#b2a184");
      body.forEach((_, i) =>
        L(p, y + lh * (i + 1), 1080 - 2 * p, 1, "#d8c8a8"),
      );
    } else {
      L(0, 0, 62, h, "#304744");
      L(84, 0, 2, h, "#83918a");
      for (let i = 0; i < 5; i++) {
        const a = 90 + (i * (h - 180)) / 4;
        L(0, a, 47, 4, "#d9c9a8");
        c.beginPath();
        c.arc(51, a, 7, 0, Math.PI * 2);
        c.fillStyle = ink;
        c.fill();
      }
      Array.from("共讀藏本").forEach((s, i) =>
        T(980, 105 + 45 * i, s, 33, sage, "center"),
      );
      T(p, 112, style.day.replaceAll("-", " / "), 32, muted);
    }
    credit(1080 - p - 100, h - 159, 37, ink, "right");
    L(1080 - p - 70, h - 195, 70, 70, "#a34330");
    Array.from("共讀小屋").forEach((s, i) =>
      T(
        1080 - p - 52 + (i % 2) * 33,
        h - 178 + Math.floor(i / 2) * 34,
        s,
        28,
        paper,
        "center",
      ),
    );
  } else if (fam === "calendar") {
    if (k === "calendar") {
      fit(c, im, 0, 0, 1080, 480);
      L(69, 395, 251, 239, bg);
      T(190, 514, day, 178, rose, "center");
      T(369, 553, year + "   /   " + month, 57, sage);
      T(982, 566, "共 读 日 历", 29, ink, "right");
      L(p, 642, 1080 - 2 * p, 2, "#bfb39e");
    } else {
      T(p, 176, month + " / " + day, 135, sage);
      T(964, 191, year + "    共读手历", 35, ink, "right");
      L(p, 278, 848, 2, sage);
      fit(c, im, 0, h - 339, 1080, 339);
    }
    credit(p, h - (k === "calendar" ? 90 : 391), 33, sage);
  } else if (fam === "photo") {
    if (k === "photo") {
      fit(c, im, 0, 0, 1080, h);
      y = h - bh - 197 - extra;
      const g = c.createLinearGradient(0, y - 460, 0, y - 32);
      g.addColorStop(0, "#0c1a2300");
      g.addColorStop(1, "#0c1a23b6");
      L(0, 0, 1080, h, g);
      L(p, y - 30, 87, 3, fg);
    } else fit(c, im, 67, 67, 946, 598);
    credit(p, h - 95, 33, fg);
    T(1080 - p, h - 95, style.day, 30, fg, "right");
  } else if (pair) {
    T(p, 104, "共 读  ·  两 人", 30, sage);
    T(1080 - p, 104, style.day, 31, sage, "right");
    credit(1080 - p, y + bh + 54 + extra, 32, muted, "right");
    let start = h - (duet ? 334 : 363) - added + extra;
    if (duet) L(540, start - 20, 2, h - start - 78, "#b1c3bc");
    else L(p, start - 64, 1080 - 2 * p, 2, "#ccbdac");
    notes.forEach((n, i) => {
      if (!n) return;
      const x = i ? (duet ? p + 479 : 1080 - p) : p,
        align = !duet && i ? "right" : "left",
        color = i ? sage : rose;
      T(x, start, n.name, 29, color, align, "H");
      n.lines.forEach((s, j) =>
        T(x, start + 61 + 52 * j, s, 36, color, align, i ? "H" : "S"),
      );
      if (!duet) start += 163 + 52 * Math.max(0, n.lines.length - 1);
    });
  } else {
    if (k === "minimal") {
      T(p, 96, "R E A D I N G    H O U S E", 25);
      L(p, 154, 94, 10, rose);
      T(1080 - p, 96, style.day, 26, muted, "right");
      L(p, h - 173 - extra, 1080 - 2 * p, 2, ink);
    } else {
      T(p, 106, "“", 168, "#efb68c");
      T(1080 - p, 87, "Nº  " + month + day, 36, paper, "right");
      L(p, h - 182 - extra, 132, 6, "#ecb28f");
    }
    credit(p, h - 103, 35, fg);
  }
  body.forEach((s, i) => T(p, y + lh * (i + 0.5), s, z, fg, "left", mode));
  return c.canvas;
}
function free(d, im, s) {
  const colors = {
    古典: "#f2e6d1",
    日历: "#dce4d9",
    墨白: "#fafafa",
    图片: "#eee9dd",
    共读: "#e6d9d7",
  };
  const entries = [],
    cal = s.theme === "日历" && s.date,
    top = cal ? 500 : 250;
  function add(str, z, color, step, mode = "H") {
    for (const line of rows(str, 1180, z, 0, mode))
      entries.push({ line, z, color, step, mode });
  }
  add(
    d.text,
    +s.size,
    s.ink,
    Math.floor((s.size * s.leading) / 100),
    s.font === "黑体" ? "H" : "S",
  );
  for (const [name, msg] of d.notes)
    add(
      "\n" + name + "　" + msg,
      30,
      name === "知夏" ? "#425975" : "#784f32",
      54,
    );
  const footer = [s.title && d.title, s.author && d.author]
    .filter(Boolean)
    .join("　");
  if (footer) add("\n—— " + footer, 30, s.ink, 50);
  const total = entries.reduce((a, b) => a + b.step, 0),
    h = Math.max({ 方形: 1440, 横版: 960 }[s.ratio] || 1920, total + top + 180);
  const c = board(h * 0.75, colors[s.theme], 1);
  c.scale(0.75, 0.75);
  if (im) {
    c.save();
    c.globalAlpha = s.opacity / 100;
    c.filter = "brightness(" + s.brightness + "%)";
    fit(c, im, 0, 0, 1440, h, s.zoom / 100, s.x / 100, s.y / 100);
    c.restore();
  }
  c.fillStyle = "rgba(255,250,241," + s.mask / 100 + ")";
  c.strokeStyle = s.ink;
  c.lineWidth = 2;
  c.fillRect(68, 70, 1304, h - 140);
  c.strokeRect(68, 70, 1304, h - 140);
  if (cal) {
    text(c, 720, 222, s.day.slice(-2), 196, s.ink, "center");
    text(
      c,
      720,
      362,
      s.day.slice(0, 7).replace("-", "  /  "),
      30,
      s.ink,
      "center",
    );
    rule(c, 668, 422, 104, 2, s.ink);
  } else if (s.date) text(c, 132, 129, s.day, 30, s.ink);
  text(c, 1308, 151, "共 读 小 屋", 30, s.ink, "right");
  let y = top + ((h - total - top - 160) * s.position) / 100;
  for (const e of entries) {
    text(
      c,
      { 左: 130, 右: 1310, 居中: 720 }[s.align],
      y + e.z / 2,
      e.line,
      e.z,
      e.color,
      { 左: "left", 右: "right", 居中: "center" }[s.align],
      e.mode,
    );
    y += e.step;
  }
  return c.canvas;
}
