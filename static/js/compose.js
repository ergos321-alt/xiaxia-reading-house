// All metrics in 1080 design units. The exported image is a single, scaled canvas.
const W = 1080,
  canvas = () => document.createElement("canvas"),
  probe = canvas().getContext("2d");
const parts =
  Intl.Segmenter && new Intl.Segmenter("zh", { granularity: "grapheme" });
const glyphs = (s) =>
  parts ? Array.from(parts.segment(s), (g) => g.segment) : Array.from(s);
const stop = /^[，。？！、：；）”’》〉】〕…—,.!?:;\]」』％～]/u,
  open = /[（《“‘〈【〔「『(]$/u;
const face = (z, mode = "S") =>
  z +
  "px " +
  (mode === "H"
    ? "system-ui,sans-serif"
    : '"Songti SC","Noto Serif CJK SC",SimSun,serif');
function measure(s, z, t = 0, mode = "S") {
  probe.font = face(z, mode);
  probe.letterSpacing = t + "px";
  return probe.measureText(s).width - t;
}
function rows(s, w, z, t = 0, mode = "S") {
  const out = [];
  for (const line of s.replace(/\r\n?/g, "\n").split("\n")) {
    if (!line) {
      out.push("");
      continue;
    }
    const a = glyphs(line);
    for (let i = 0; i < a.length;) {
      const fits = (j) =>
        measure(a.slice(i, j).join(""), z, t, mode) <= w + 0.05;
      let j = i + 1;
      while (j < a.length && fits(j + 1)) j++;
      const legal = (k) =>
        k === a.length ||
        (!stop.test(a[k]) &&
          !open.test(a[k - 1]) &&
          !(/[A-Za-z0-9]/.test(a[k - 1]) && /[A-Za-z0-9]/.test(a[k])));
      let k = j;
      while (
        k > i + 1 &&
        (!legal(k) ||
          (a.length - k > 0 &&
            a.length - k < Math.min(5, Math.ceil((j - i) * 0.29)) &&
            k > i + 3))
      )
        k--;
      if (k === i + 1 && j > k && !legal(k)) k = j;
      out.push(a.slice(i, k).join(""));
      i = k;
    }
  }
  return out;
}
function layoutText(text, w, z, t, lh, mode = "S") {
  let lines = rows(text, w, z, t, mode),
    y = 0;
  const paragraphEnds = new Set();
  let count = 0;
  for (const line of text.split("\n")) {
    count += line.length;
    if (glyphs(line).length > 32) paragraphEnds.add(count);
  }
  let passed = 0;
  const runs = lines.map((s) => {
    if (passed && s && paragraphEnds.has(passed)) y += lh * 0.36;
    passed += s.length;
    let top = y;
    y += s ? lh : lh * 0.57;
    return { s, top };
  });
  return { lines, runs, w, z, t, lh, h: y - lh + z, mode };
}
function pen(c, x, y, s, z, color, anchor = "left", t = 0, mode = "S") {
  c.fillStyle = color;
  c.textAlign = anchor;
  c.textBaseline = "alphabetic";
  c.font = face(z, mode);
  c.letterSpacing = t + "px";
  c.fillText(
    s,
    x + (anchor === "center" ? t / 2 : anchor === "right" ? t : 0),
    y + z * 0.87,
  );
}
function paint(c, b, x, y, ink, align = "left") {
  for (const r of b.runs)
    if (r.s) pen(c, x, y + r.top, r.s, b.z, ink, align, b.t, b.mode);
}
function rule(c, x, y, w, h, col) {
  c.fillStyle = col;
  c.fillRect(x, y, w, h);
}
function board(h, paper, scale) {
  let el = canvas();
  el.width = Math.round(W * scale);
  el.height = Math.ceil(h * scale);
  if (el.height > 16000 || el.width * el.height > 18000000)
    throw Error("这段选文超过单张长图上限，请缩短选文。");
  let c = el.getContext("2d");
  c.scale(scale, scale);
  c.imageSmoothingQuality = "high";
  rule(c, 0, 0, W, h + 1, paper);
  return c;
}
function frame(c, im, y, w = W, x = 0) {
  c.drawImage(im, x, y, w, ratio(im, w));
}
function ratio(im, w = W) {
  return (w * im.height) / im.width;
}
function colour(im) {
  const o = canvas();
  o.width = o.height = 32;
  const c = o.getContext("2d");
  rule(c, 0, 0, 32, 32, "#fff");
  c.drawImage(im, 0, 0, 32, 32);
  const d = c.getImageData(0, 0, 32, 32).data;
  let t = 0,
    rgb = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) {
    let q =
      0.2 +
      (Math.max(...d.slice(i, i + 3)) - Math.min(...d.slice(i, i + 3))) / 80;
    for (let j = 0; j < 3; j++) rgb[j] += d[i + j] * q;
    t += q;
  }
  rgb = rgb.map((v) => v / t);
  const mix = (a, b, p) => a.map((v, i) => Math.round(v * p + b[i] * (1 - p)));
  const paper = mix(rgb, [255, 254, 248], 0.14),
    ink = mix(rgb, [20, 20, 18], 0.2);
  return {
    paper: "rgb(" + paper + ")",
    ink: "rgb(" + ink + ")",
    accent: "rgb(" + mix(rgb, [32, 29, 24], 0.45) + ")",
  };
}
// Extend only the upper sky or bare paper. The full painting remains undistorted.
function lower(c, im, h, blank) {
  const ih = ratio(im),
    y = h - ih,
    overlap = blank * ih;
  if (y > 0 && blank < 0.2) {
    frame(c, im, y);
    // Mirror narrow strips of unmarked silk without stretching the grain.
    const stride = Math.floor(overlap * 0.76);
    for (let i = 0; y + stride - i * stride > 0; i++) {
      c.save();
      c.translate(0, y + stride - i * stride);
      c.scale(1, i % 2 ? 1 : -1);
      c.drawImage(
        im,
        0,
        (im.height * stride) / ih,
        im.width,
        (im.height * stride) / ih,
        0,
        i % 2 ? -stride - 0.3 : -0.3,
        W,
        stride + 0.6,
      );
      c.restore();
    }
  } else if (y > 0) {
    c.drawImage(
      im,
      0,
      0,
      im.width,
      im.height * blank,
      0,
      0,
      W,
      y + overlap + 1,
    );
    c.save();
    c.beginPath();
    c.rect(0, y + overlap, W, ih);
    c.clip();
    frame(c, im, y);
    c.restore();
  } else frame(c, im, y);
}
// Each verified context is immutable for the lifetime of one selection.
// Thumbnail and full-size canvases share line breaks but never image buffers.
const layouts = new WeakMap();
export function render(key, d, im, scale = 1) {
  if (!layouts.has(d)) layouts.set(d, new Map());
  const cache = layouts.get(d);
  function typeset(...args) {
    const signature = JSON.stringify(args);
    if (!cache.has(signature)) cache.set(signature, layoutText(...args));
    return cache.get(signature);
  }
  const { text, title, author } = d,
    short = glyphs(text).length <= 26;
  const long = text.split("\n").some((l) => glyphs(l).length > 30);
  const palette = key === "original" || key === "mount" ? colour(im) : null,
    ih = ratio(im);
  let z = short ? 64 : long ? 48 : 53,
    width = 860,
    tracking = short ? 5 : 1.8,
    mode = "S",
    al = long ? "left" : "center";
  if (key === "iris") {
    width = 506;
    z = short ? 56 : 46;
    tracking = 2;
  }
  if (key === "snow") {
    z = short ? 60 : long ? 48 : 54;
  }
  if (key === "garden") {
    width = 690;
    z = short ? 57 : long ? 43 : 49;
    tracking = 2;
  }
  if (key === "cape") {
    mode = "H";
    z = short ? 79 : long ? 48 : 56;
    al = "left";
  }
  if (key === "home") {
    z = short ? 58 : long ? 47 : 51;
  }
  if (key === "hare") {
    width = 834;
    z = short ? 66 : long ? 48 : 51;
    al = "left";
  }
  if (key === "orchard") {
    width = 882;
    z = short ? 63 : long ? 48 : 53;
  }
  if (key === "tide" && short) {
    z = 72;
    tracking = 6;
  }
  if (
    key === "mist" &&
    glyphs(title + author).length < 8 &&
    /^[\p{Script=Han}，。、！？\n]+$/u.test(text) &&
    text.split("\n").length <= 6 &&
    text.split("\n").every((l) => l && glyphs(l).length <= 10)
  ) {
    const lines = text.split("\n"),
      n = lines.length,
      fs = n < 4 ? 74 : 68,
      length = Math.max(...lines.map((l) => glyphs(l).length)) * fs * 1.22,
      top = 173,
      h = Math.max(1410, top + length + ih * 0.86),
      c = board(h, "#e6cfac", scale);
    lower(c, im, h, 0.14);
    const x = 601 + (n - 1) * 68;
    lines.forEach((l, i) =>
      glyphs(l).forEach((g, j) => {
        const p = stop.test(g);
        pen(
          c,
          x - i * 136 + (p ? 29 : 0),
          top + j * fs * 1.22 + (p ? -34 : 0),
          g,
          fs,
          "#262521",
          "center",
        );
      }),
    );
    let ax = x - n * 136 - 23,
      ay = top + 30;
    for (const g of glyphs(title + "　" + author)) {
      pen(c, ax, ay, g, 38, "#594638", "center");
      ay += 52;
    }
    c.strokeStyle = "#9a3828";
    c.lineWidth = 3;
    c.strokeRect(ax - 24, ay + 18, 48, 87);
    pen(c, ax, ay + 25, "共", 34, "#9a3828", "center");
    pen(c, ax, ay + 61, "讀", 34, "#9a3828", "center");
    return c.canvas;
  }
  let b = typeset(
    text,
    width,
    z,
    tracking,
    Math.round(z * (key === "cape" ? 1.47 : 1.8)),
    mode,
  );
  let credit = typeset(
    ((title ? "《" + title + "》" : "") + "  " + author).trim(),
    width,
    36,
    2,
    56,
  );
  let ch = credit.h,
    group = b.h + 85 + ch;
  let c;
  if (key === "iris") {
    // Use the whole page below the flowers. Reflow from an exact character boundary.
    const tail = long && b.h > 1300,
      split = tail ? b.runs.findIndex((r) => r.top > 1180) : -1;
    const first = split < 0 ? b : { ...b, runs: b.runs.slice(0, split) };
    const y = tail ? 310 : Math.max(295, (ih - group) * 0.5 + 39);
    let rest = null;
    if (split > 0) {
      const used = first.runs.reduce((v, r) => v + r.s.length, 0);
      let count = 0,
        idx = 0;
      while (count < used && idx < text.length) {
        if (text[idx] !== "\n") count++;
        idx++;
      }
      rest = typeset(
        text.slice(idx).replace(/^\n/, ""),
        866,
        z,
        tracking,
        b.lh,
      );
    }
    const after = rest ? 1660 + rest.h : y + b.h;
    const h = Math.ceil(Math.max(ih, after + ch + 232));
    c = board(h, "#fee5bb", scale);
    frame(c, im, 0);
    if (h > ih) {
      const fade = c.createLinearGradient(0, ih - 244, 0, ih - 6);
      fade.addColorStop(0, "rgba(254,229,187,0)");
      fade.addColorStop(1, "#fee5bb");
      rule(c, 0, ih - 244, W, 249, fade);
    }
    const x = al === "left" ? 466 : 720;
    paint(c, first, x, y, "#38253a", al);
    if (rest) paint(c, rest, 107, 1660, "#38253a");
    paint(
      c,
      credit,
      rest ? 973 : x,
      after + 105,
      "#774a38",
      rest ? "right" : al,
    );
  } else if (key === "snow") {
    const h = Math.ceil(Math.max(ih, ih * 0.58 + group + 185)),
      delta = h - ih;
    c = board(h, "#f5eee4", scale);
    const cut = ih * 0.55;
    c.save();
    c.beginPath();
    c.rect(0, 0, W, cut + 1);
    c.clip();
    frame(c, im, 0);
    c.restore();
    if (delta > 0)
      c.drawImage(
        im,
        0,
        im.height * 0.55,
        im.width,
        im.height * 0.2,
        0,
        cut,
        W,
        ih * 0.2 + delta + 0.4,
      );
    c.save();
    c.beginPath();
    c.rect(0, cut + ih * 0.2 + delta, W, ih * 0.25 + 1);
    c.clip();
    frame(c, im, delta);
    c.restore();
    if (!delta) frame(c, im, 0);
    const y = ih * 0.42 + (h - ih * 0.56 - group) * 0.5;
    paint(c, b, al === "left" ? 110 : 540, y, "#292a2a", al);
    paint(c, credit, al === "left" ? 110 : 540, y + b.h + 85, "#913d24", al);
  } else if (["tide", "mist", "cape"].includes(key)) {
    const night = key === "tide",
      ink = night ? "#fff2ce" : key === "cape" ? "#123452" : "#322e28";
    const reserve = ih * { tide: 0.52, mist: 0.86, cape: 0.64 }[key];
    const h = Math.ceil(
      Math.max(key === "mist" ? 1350 : ih, group + reserve + 238),
    );
    c = board(h, night ? "#050826" : "#faf0dc", scale);
    lower(c, im, h, key === "mist" ? 0.15 : 0.28);
    let y = (h - reserve - group) * 0.5,
      x = al === "center" ? 540 : (W - width) / 2;
    paint(c, b, x, y, ink, al);
    if (night || key === "mist")
      rule(
        c,
        x - (al === "center" ? 35 : 0),
        y + b.h + 54,
        70,
        2.5,
        night ? "#d3ad69" : "#a35738",
      );
    paint(c, credit, x, y + b.h + 106, night ? "#e2c998" : ink, al);
  } else if (key === "garden") {
    const extra = Math.max(0, Math.ceil(group + 180 - ih * 0.65)),
      h = ih + extra;
    c = board(h, "#f6ebd5", scale);
    if (extra === 0) frame(c, im, 0);
    else {
      // Opposing reflected repeats preserve the outside borders for tall texts.
      const mid = ih * 0.5;
      const pieces = 2 * Math.ceil(extra / (ih * 0.36)),
        step = extra / pieces;
      c.save();
      c.beginPath();
      c.rect(0, 0, W, mid + 0.5);
      c.clip();
      frame(c, im, 0);
      c.restore();
      for (let i = 0; i < pieces; i++) {
        c.save();
        c.translate(0, mid + i * step + (i % 2 ? 0 : step));
        c.scale(1, i % 2 ? 1 : -1);
        c.drawImage(
          im,
          0,
          ((mid - step) / ih) * im.height,
          im.width,
          (step / ih) * im.height,
          0,
          -0.5,
          W,
          step + 1,
        );
        c.restore();
      }
      c.save();
      c.beginPath();
      c.rect(0, mid + extra - 0.1, W, ih);
      c.clip();
      frame(c, im, extra);
      c.restore();
    }
    let y = (h - group) * 0.5 + 24;
    paint(c, b, al === "left" ? (W - width) / 2 : 540, y, "#29263a", al);
    paint(c, credit, 540, y + b.h + 85, "#913825", "center");
  } else if (key === "home") {
    const notes = ["知夏", "张超"]
      .map((who) => [
        who,
        d.notes
          .filter((n) => n[0] === who && n[1])
          .map((n) => n[1])
          .join("\n\n"),
      ])
      .filter((n) => n[1]);
    const span = notes.length === 2 ? 398 : 860,
      cols = notes.map(([who, s]) => ({ who, b: typeset(s, span, 39, 1, 67) }));
    const ah = ratio(im),
      block = cols.length ? Math.max(...cols.map((n) => n.b.h)) + 206 : 0;
    const h = ah + group + block + 205;
    c = board(h, "#f8efd9", scale);
    frame(c, im, 0);
    paint(c, b, al === "left" ? 110 : 540, ah + 91, "#362821", al);
    paint(c, credit, 540, ah + 91 + b.h + 72, "#79533a", "center");
    let top = ah + 91 + group + 78;
    cols.forEach((n, i) => {
      const x = 105 + i * 468,
        color = n.who === "张超" ? "#844134" : "#34546a";
      rule(c, x, top, span, 2, color);
      pen(
        c,
        x,
        top + 30,
        n.who === "张超" ? "张先生" : n.who,
        34,
        color,
        "left",
        4,
        "H",
      );
      paint(c, n.b, x, top + 103, "#42372a");
    });
  } else if (key === "hare") {
    const h = Math.max(1410, group + 940);
    c = board(h, "#f7f4ed", scale);
    let x = 123;
    pen(c, x, 101, "FLORA   &   FAUNA", 25, "#545446", "left", 5, "H");
    rule(c, x, 162, 834, 2, "#6e7167");
    paint(c, b, x, 271, "#221f19");
    paint(c, credit, x, 271 + b.h + 85, "#6a5846");
    c.globalCompositeOperation = "multiply";
    frame(c, im, h - 708, 646, 377);
  } else {
    const inset = key === "mount";
    const aw = Math.min(
        inset ? 904 : W,
        (im.width / im.height) * (inset ? 1000 : 1270),
      ),
      ah = ratio(im, aw);
    let top = inset ? 88 : 0,
      h = Math.max(1340, top + ah + group + 218);
    c = board(h, key === "orchard" ? "#fcf5e6" : palette.paper, scale);
    frame(c, im, top, aw, (W - aw) / 2);
    let y = (h + ah + top - group) / 2;
    paint(
      c,
      b,
      al === "left" ? (W - width) * 0.5 : 540,
      y,
      key === "orchard" ? "#2f3b31" : palette.ink,
      al,
    );
    paint(
      c,
      credit,
      al === "left" ? (W + width) * 0.5 : 540,
      y + b.h + 85,
      key === "orchard" ? "#925337" : palette.accent,
      al === "left" ? "right" : al,
    );
  }
  return c.canvas;
}
