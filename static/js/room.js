"use strict";
(() => {
  const canvas = $("#view"),
    ctx = canvas.getContext("2d"),
    box = $("#canvasBox"),
    blur = $("#blur"),
    sheet = $("#sheet"),
    dock = $("#dock"),
    targets = $("#targets"),
    loading = $("#loading");
  const root = "/study/r2/",
    reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const skies = {
    spring: "春日新绿",
    summer: "夏日晴空",
    firefly: "夏夜萤火",
    autumn: "秋日黄叶",
    snow: "冬日雪景",
    rain: "雨夜城市",
    moon: "月夜湖畔",
    mist: "清晨薄雾",
  };
  const modes = {
    morning: "晨间",
    afternoon: "午后",
    warm: "暖灯",
    night: "深夜",
  };
  const pets = {
    curl: "蜷缩睡觉",
    rest: "趴卧休息",
    sit: "坐着望你",
    stand: "自然站立",
    nest: "窝中睡觉",
    red: "红背带衣",
    blue: "浅蓝衣服",
    bed: "空窝",
  };
  const namesR = {
    flowers: "花瓶",
    tea: "茶杯",
    books: "书本",
    pillow: "抱枕",
    plant: "绿植",
    frame: "相框",
    photo: "照片",
    note: "便签",
  };
  const actions = {
    shelf: "library",
    collection: "collection",
    read: "recent",
    window: "room",
    open: "room",
    player: "music",
    records: "music",
    board: "note",
    photo: "note",
    note: "note",
    mail: "letter",
    books: "recent",
    pillow: "recent",
    table: "recent",
    pet: "dog",
    empty: "dog",
    frame: "decor",
    flowers: "decor",
    plant: "decor",
    tea: "recent",
  };
  const labels = {
    shelf: "私人书架",
    collection: "收藏柜",
    read: "继续阅读",
    window: "窗景",
    player: "唱片机",
    records: "唱片",
    board: "软木板",
    mail: "信箱",
    deskLamp: "台灯",
    floorlamp: "落地灯",
    pet: "林丢丢",
    empty: "宠物小窝",
    open: "窗帘",
    table: "茶几",
    ...namesR,
  };
  const images = new Map(),
    masks = new Map(),
    pending = new Map(),
    clamp = (v, l, h) => Math.max(l, Math.min(v, h));
  let cfg,
    kind,
    D,
    W,
    H,
    room,
    state,
    base,
    backup,
    mode = "",
    pick = "flowers",
    undo = [],
    hit = [],
    held,
    raf = 0,
    last = 0,
    t = 0,
    turn = 0,
    arm = 0,
    curtain,
    fade,
    active = false,
    stamp = "",
    dirty = false,
    busy = false,
    mediaId = 0;
  const fetchLayer = async (key, url = root + key + ".webp") => {
    if (images.has(key)) return;
    if (pending.has(key)) return pending.get(key);
    const load = (async () => {
      const img = new Image();
      img.src = url;
      await img.decode();
      images.set(key, img);
    })();
    pending.set(key, load);
    try {
      await load;
    } finally {
      pending.delete(key);
    }
  };
  function layout() {
    kind = innerWidth < innerHeight ? "tall" : "wide";
    D = cfg[kind];
    [W, H] = D.size;
    canvas.width = W;
    canvas.height = H;
    ctx.imageSmoothingQuality = "high";
    const scale = Math.min(innerWidth / W, innerHeight / H);
    box.style.width = W * scale + "px";
    box.style.height = H * scale + "px";
    const factor = Math.max(innerWidth / W, innerHeight / H);
    blur.style.width = W * factor * 1.1 + "px";
    blur.style.height = H * factor * 1.1 + "px";
    blur.width = W / 15;
    blur.height = H / 15;
    stamp = "";
  }
  const bgKey = () =>
    kind === "tall" && innerWidth <= 600 && devicePixelRatio * innerWidth <= 700
      ? "tall-small"
      : kind;
  async function resize() {
    if (!cfg) return;
    if (held) cancelDrag();
    layout();
    if (!images.has(bgKey())) await fetchLayer(bgKey());
    render();
  }
  function defaults(d) {
    const old = {
      春日破晓: "spring",
      夏夜萤火: "firefly",
      秋日黄昏: "autumn",
      冬日雪景: "snow",
      雨夜: "rain",
    };
    const period =
      d.scene === "雨夜"
        ? "warm"
        : d.scene === "夏夜萤火"
          ? "night"
          : "afternoon";
    const saved =
      d.r2 && typeof d.r2 === "object" && !Array.isArray(d.r2)
        ? structuredClone(d.r2)
        : {};
    saved.stored = Array.isArray(saved.stored)
      ? saved.stored.filter((k) => Object.hasOwn(namesR, k))
      : [];
    saved.positions = Object.fromEntries(
      ["wide", "tall"].map((k) => [
        k,
        Object.fromEntries(
          Object.entries(saved.positions?.[k] || {}).filter(
            ([key, p]) =>
              Object.hasOwn(namesR, key) &&
              Array.isArray(p) &&
              p.length === 2 &&
              p.every(Number.isFinite),
          ),
        ),
      ]),
    );
    saved.angles = Object.fromEntries(
      ["note", "photo"].map((k) => [
        k,
        clamp(Number(saved.angles?.[k]) || 0, -12, 12),
      ]),
    );
    return {
      period,
      sky: old[d.scene] || "spring",
      floorlamp: false,
      deskLamp: false,
      pose: "auto",
      slot: "auto",
      bed: false,
      ...saved,
      closed: !!d.closed,
      still: !!d.still,
      power: d.power ?? 100,
      positions: { wide: {}, tall: {}, ...structuredClone(saved.positions) },
      stored: [...(saved.stored || [])],
    };
  }
  function sync() {
    if (mode || busy) return;
    room = type("room", true)[0];
    state = defaults(room?.data || {});
    if (editing) return;
    if (!Object.hasOwn(modes, state.period)) state.period = "afternoon";
    if (!Object.hasOwn(skies, state.sky)) state.sky = "spring";
    if (!Object.hasOwn(pets, state.pose)) state.pose = "auto";
    if (curtain == null || reduced.matches) curtain = +state.closed;
    const serial = ++mediaId;
    for (const kind of ["decor", "note"]) {
      const r = type(kind).find((r) => r.data.media);
      if (!r) continue;
      fetchLayer(r.data.media, media(r.data.media))
        .then(() => {
          if (serial === mediaId) render();
        })
        .catch(() => message("照片暂时不可用"));
    }
    navigation();
    render();
  }
  function cover(img, x, y, w, h) {
    const s = Math.max(w / img.width, h / img.height),
      a = w / s,
      b = h / s;
    ctx.drawImage(
      img,
      (img.width - a) / 2,
      (img.height - b) / 2,
      a,
      b,
      x,
      y,
      w,
      h,
    );
  }
  const tau = 2 * Math.PI;
  const random = (i) => Math.abs(Math.sin(54.31 * i + 6.34) * 3501.13) % 1;
  function weather(sky, x, y, w, h) {
    if (state.still || reduced.matches || curtain === 1) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.translate(x, y);
    ctx.scale(w / 780, w / 780);
    const height = (h * 780) / w;
    for (let i = 0; i < ({ rain: 56, snow: 34, firefly: 14 }[sky] || 0); i++) {
      const q = random(i),
        n = random(i + 102),
        k = random(i + 222);
      let X = q * 780,
        Y = n * height;
      ctx.beginPath();
      if (sky === "rain") {
        X = (X - ((30 * t) % 780) + 780) % 780;
        Y = ((Y + t * (340 + 140 * k)) % (height + 24)) - 24;
        ctx.moveTo(X, Y);
        ctx.lineTo(X - 1.4, Y + 8 + n * 14);
        ctx.strokeStyle = "rgba(243,251,255," + (0.18 + 0.18 * k) + ")";
        ctx.lineWidth = 1;
        ctx.stroke();
      } else if (sky === "snow") {
        ctx.arc(
          X + 8 * Math.sin(t + q * tau),
          (Y + t * (16 + 30 * k)) % height,
          1 + 2 * k,
          0,
          tau,
        );
        ctx.fillStyle = "#fffdf2da";
        ctx.fill();
      } else {
        ctx.globalAlpha =
          0.54 + 0.45 * Math.sin((t * tau) / (2.4 + 2.6 * k) + q * tau);
        ctx.fillStyle = "#fff991";
        ctx.shadowBlur = 7;
        ctx.shadowColor = "#fff73d";
        ctx.arc(
          X + 12 * Math.sin(0.7 * t + q * 75),
          height * 0.4 + Y * 0.6 + 10 * Math.sin(t + n * 65),
          1.6,
          0,
          tau,
        );
        ctx.fill();
      }
    }
    ctx.restore();
  }
  function curtains(x, y, w, h) {
    if (curtain < 1) ctx.drawImage(images.get("open"), x, y, w, h);
    if (curtain <= 0) return;
    ctx.save();
    ctx.beginPath();
    const extent = (w * curtain) / 2;
    ctx.rect(x, y, extent, h);
    ctx.rect(x + w - extent, y, extent, h);
    ctx.clip();
    ctx.drawImage(images.get("closed"), x, y, w, h);
    ctx.restore();
  }
  function record(key, x, y, w, h) {
    ctx.save();
    if (key === "vinyl") {
      ctx.translate(x + w / 2, y + h / 2);
      ctx.scale(1, h / w);
      ctx.rotate(turn);
      ctx.drawImage(images.get(key), -w / 2, -w / 2, w, w);
    } else {
      ctx.translate(x + w * 0.9, y + h * 0.15);
      ctx.rotate(arm * -0.31);
      ctx.drawImage(images.get(key), -w * 0.9, -h * 0.15, w, h);
    }
    ctx.restore();
  }
  function drawPet(key, slot) {
    const p = cfg.poses[key],
      [x, y, w, h] = p.slots[kind][slot],
      sh = Math.round(w * (p.shadow === "soft.png" ? 0.21 : 0.115));
    ctx.drawImage(
      images.get(p.shadow.split(".")[0]),
      x,
      y + h - Math.round(0.72 * sh),
      w,
      sh,
    );
    ctx.drawImage(images.get(key), x, y, w, h);
    hit.push([key === "bed" ? "empty" : "pet", x, y, w, h, key]);
  }
  function pose() {
    const [k, i] = D.petMode[state.period],
      slot = state.slot === "auto" ? i : +state.slot === 1 ? 1 : 0;
    const id = state.pose === "auto" ? k : state.pose;
    if (state.bed && id !== "nest" && id !== "bed") drawPet("bed", 1 - slot);
    drawPet(id, slot);
  }
  function memory(key, x, y, w, h) {
    const r =
      key === "frame"
        ? type("decor").find((r) => r.data.media)
        : key === "photo"
          ? type("note").find((r) => r.data.media)
          : null;
    if (r && images.has(r.data.media)) {
      const edge = key === "frame" ? 0.125 : 0.09;
      cover(
        images.get(r.data.media),
        x + edge * w,
        y + edge * h,
        w * (1 - edge * 2),
        h * (key === "frame" ? 0.75 : 0.68),
      );
    }
    if (key === "note") {
      const note = type("note").find((r) => !r.data.media && (r.data.text || r.data.title));
      if (note) {
        ctx.fillStyle = "#563b2f";
        ctx.font = "10px serif";
        const text = Array.from(note.data.text || note.data.title);
        for (let i = 0; i < 4; i++)
          ctx.fillText(
            text.slice(i * 5, i * 5 + 5).join(""),
            x + 7,
            y + 17 + 12 * i,
            w - 14,
          );
      }
    }
  }
  function pinned(key){
    if(key!=="photo"&&key!=="note")return
    return type("note").find(r=>key==="photo"?r.data.media:!r.data.media&&(r.data.text||r.data.title))?.data.board
  }
  function placement(key,a){
    const p=pinned(key),board=D.layers.find(row=>row[0]==="board")
    if(!editing&&p&&board&&Number.isFinite(p.x)&&Number.isFinite(p.y)){
      return [board[1]+board[3]*clamp(p.x,20,80)/100-a[1]-a[3]/2,board[2]+board[4]*clamp(p.y,28,72)/100-a[2]-a[4]/2]
    }
    return state.positions[kind][key] || [0,0]
  }
  function rect(key) {
    const a = D.layers.find((l) => l[0] === key);
    if (!a) return;
    const [dx, dy] = placement(key,a);
    return [a[1] + dx, a[2] + dy, a[3], a[4]];
  }
  function render(snapshot = true) {
    if (!state || !images.has(bgKey()) || !active) return;
    if (reduced.matches) curtain = +state.closed;
    const [sky, tint, alpha] = cfg.states[state.period],
      win = D.window;
    ctx.fillStyle = "#503622";
    ctx.fillRect(0, 0, W, H);
    const fraction =
      !fade || reduced.matches
        ? 1
        : clamp((performance.now() - fade.start) / fade.duration, 0, 1);
    if (fraction === 1 && fade) {
      fade = null;
      snapshot = true;
    }
    const mix = fraction * fraction * (3 - 2 * fraction);
    if (fade && state.sky !== fade.sky) {
      cover(images.get(fade.sky), ...win);
      ctx.globalAlpha = mix;
    }
    cover(images.get(state.sky) || images.get(sky), ...win);
    ctx.globalAlpha = 1;
    weather(state.sky, ...win);
    ctx.drawImage(images.get(bgKey()), 0, 0, W, H);
    hit = [];
    for (const [key, a, b, w, h, source] of D.layers) {
      const host = source || key;
      if (key.endsWith("Glow") || state.stored.includes(host)) continue;
      const [dx, dy] = placement(host,[key,a,b,w,h]),
        x = a + dx,
        y = b + dy;
      const angle = (((!editing && pinned(host)?.angle) || state.angles[host] || 0) * Math.PI) / 180;
      if (angle) {
        const [left, top, width, height] = rect(host);
        const cx = left + width / 2,
          cy = top + height / 2;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle);
        ctx.translate(-cx, -cy);
      }
      if (key === "open") curtains(x, y, w, h);
      else if (key === "vinyl" || key === "arm") record(key, x, y, w, h);
      else {
        ctx.drawImage(images.get(key), x, y, w, h);
        memory(key, x, y, w, h);
      }
      if (angle) ctx.restore();
      if (!source)
        hit.push([
          key,
          x,
          y,
          w,
          h,
          key === "open" && curtain > 0.5 ? "closed" : key,
          angle,
        ]);
    }
    pose();
    if (fade && state.period !== fade.period) {
      const [, prev, opacity] = cfg.states[fade.period];
      ctx.globalAlpha = opacity * (1 - mix);
      ctx.fillStyle = prev;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = alpha * mix;
    } else ctx.globalAlpha = alpha;
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
    const level = state.power / 100;
    for (const [key, x, y, w, h, lamp] of D.layers) {
      if (!key.endsWith("Glow")) continue;
      const intensity =
        (state[lamp] ? level : 0) * mix +
        (fade?.[lamp] ? fade.power / 100 : 0) * (1 - mix);
      if (!intensity) continue;
      ctx.globalAlpha = intensity;
      ctx.drawImage(images.get(key), x, y, w, h);
      ctx.globalAlpha = 1;
    }
    if (snapshot) {
      blur.getContext("2d").drawImage(canvas, 0, 0, blur.width, blur.height);
      buildTargets();
    }
    if (editing && !state.stored.includes(pick)) {
      const r = rect(pick);
      if (r) {
        const [x, y, w, h] = r;
        ctx.strokeStyle = ctx.fillStyle = "#faf6ed";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(x - 6, y - 6, w + 12, h + 12, 9);
        ctx.stroke();
        for (const a of [x - 6, x + w + 6])
          for (const b of [y - 6, y + h + 6]) {
            ctx.beginPath();
            ctx.arc(a, b, 7, 0, tau);
            ctx.fill();
          }
      }
    }
    if (
      !raf &&
      !document.hidden &&
      !reduced.matches &&
      (fade ||
        !audio.paused ||
        arm > 0 ||
        curtain !== +state.closed ||
        (!state.still &&
          !state.closed &&
          ["firefly", "snow", "rain"].includes(state.sky)))
    )
      raf = requestAnimationFrame(tick);
  }
  function tick(now) {
    raf = 0;
    if (document.hidden) return;
    if (now - last < 33) {
      raf = requestAnimationFrame(tick);
      return;
    }
    const dt = Math.min(0.06, (now - last) / 1000);
    last = now;
    t += dt;
    if (!audio.paused) turn = (turn + (dt * tau * 5) / 9) % tau;
    arm = clamp(arm + ((audio.paused ? -1 : 1) * dt) / 0.42, 0, 1);
    const before = curtain;
    curtain = clamp(curtain + ((state.closed ? 1 : -1) * dt) / 0.32, 0, 1);
    render(before !== curtain && curtain === +state.closed);
  }
  function buildTargets() {
    const all = [
      ...hit,
      ...Object.entries(D.hotspots).map(([key, r]) => [key, ...r]),
    ];
    const hash = JSON.stringify(all);
    if (stamp === hash) return;
    stamp = hash;
    targets.replaceChildren();
    for (const [key, x, y, w, h, , angle] of all) {
      const b = btn(targets, "", () => activate(key));
      b.dataset.key = key;
      b.setAttribute("aria-label", labels[key]);
      Object.assign(b.style, {
        transform: angle ? "rotate(" + angle + "rad)" : "",
        left: (x / W) * 100 + "%",
        top: (y / H) * 100 + "%",
        width: (w / W) * 100 + "%",
        height: (h / H) * 100 + "%",
      });
    }
  }
  function opaque(k, u, v) {
    if (!masks.has(k)) {
      const a = document.createElement("canvas");
      a.width = a.height = 192;
      const g = a.getContext("2d");
      g.drawImage(images.get(k), 0, 0, 192, 192);
      masks.set(k, g.getImageData(0, 0, 192, 192).data);
    }
    return (
      masks.get(k)[4 * (Math.floor(u * 192) + 192 * Math.floor(v * 192)) + 3] >
      32
    );
  }
  function find(x, y) {
    const extra = [],
      min = (44 * W) / canvas.getBoundingClientRect().width;
    for (let i = hit.length - 1; i >= 0; i--) {
      const [k, a, b, w, h, img, angle = 0] = hit[i],
        dx = x - a - w / 2,
        dy = y - b - h / 2,
        u = 0.5 + (dx * Math.cos(angle) + dy * Math.sin(angle)) / w,
        v = 0.5 + (dy * Math.cos(angle) - dx * Math.sin(angle)) / h;
      if (u >= 0 && u < 1 && v >= 0 && v < 1 && opaque(img, u, v)) return k;
      // Give the narrow lamp stem a finger-sized hit area.
      if (
        k === "floorlamp" &&
        v >= 0 &&
        v < 1 &&
        Math.abs(x - a - w / 2) < min / 2
      )
        return k;
      if (
        k !== "open" &&
        (w < min || h < min) &&
        Math.abs(x - a - w / 2) < Math.max(min, w) / 2 &&
        Math.abs(y - b - h / 2) < Math.max(min, h) / 2
      )
        extra.push([k, Math.hypot(x - a - w / 2, y - b - h / 2)]);
    }
    if (extra.length) return extra.sort((a, b) => a[1] - b[1])[0][0];
    for (const [k, [a, b, w, h]] of Object.entries(D.hotspots))
      if (x >= a && x <= a + w && y >= b && y <= b + h) return k;
  }
  function navigation() {
    dock.replaceChildren();
    $("#arrange").textContent = editing ? "完成" : "布置";
    if (editing) {
      const b = btn(dock, "撤销", () => {
        if (undo.length) {
          state = undo.pop();
          dirty = undo.length > 0;
          render();
          navigation();
        } else discard();
      });
      if (!undo.length) b.textContent = "取消";
      btn(dock, namesR[pick] + " · 移动", inventory);
      btn(dock, state.stored.includes(pick) ? "取出" : "收起", () => {
        storeItem(pick);
        navigation();
      });
    } else {
      for (const [id, title] of Object.entries({
        library: "书架",
        journal: "手账",
        letter: "信箱",
        music: "音乐",
        room: "窗景",
      })) {
        const b = btn(dock, title, () => go(id));
        b.dataset.go = id;
        if (
          id === "letter" &&
          type("letter").some((r) => r.author === "xiaxia" && !r.data.read)
        ) {
          b.classList.add("unread");
          b.setAttribute("aria-label", "信箱，有新信");
        }
      }
    }
  }
  function begin(next) {
    if (mode || busy) return false;
    mode = next;
    base = structuredClone(room || {});
    backup = structuredClone(state);
    dirty = false;
    undo = [];
    return true;
  }
  function startEdit(key = "flowers") {
    if (!begin("edit")) return;
    editing = true;
    pick = key;
    navigation();
    render();
  }
  function change(delta) {
    if (
      !reduced.matches &&
      ["period", "sky", "deskLamp", "floorlamp"].some(
        (k) => k in delta && delta[k] !== state[k],
      )
    ) {
      fade = {
        ...state,
        start: performance.now(),
        duration: delta.sky ? 750 : 520,
      };
    }
    Object.assign(state, delta);
    dirty = true;
    if (reduced.matches) curtain = +state.closed;
    render();
    update();
  }
  function stash() {
    undo.push(structuredClone(state));
    if (undo.length > 80) undo.shift();
    dirty = true;
  }
  function storeItem(k) {
    stash();
    pick = k;
    if (state.stored.includes(k))
      state.stored = state.stored.filter((s) => s !== k);
    else state.stored.push(k);
    render();
    navigation();
  }
  function finish() {
    mode = "";
    editing = false;
    dirty = false;
    backup = null;
    undo = [];
    held = null;
    sheet.close();
    navigation();
    render();
  }
  function discard() {
    if (busy) return;
    fade = null;
    if (backup) state = backup;
    if (reduced.matches) curtain = +state.closed;
    finish();
  }
  async function commit() {
    if (busy) return;
    if (!dirty) return finish();
    busy = true;
    dock.inert = sheet.inert = true;
    const { closed, still, power, ...r2 } = state;
    const data = { ...base.data, closed, still, power, r2 };
    const legacy = {
      spring: "春日破晓",
      rain: "雨夜",
      firefly: "夏夜萤火",
      snow: "冬日雪景",
      autumn: "秋日黄昏",
    };
    data.scene = legacy[state.sky] || "随时间";
    data.off = !state.deskLamp && !state.floorlamp;
    try {
      const res = await api("study", {
        ...base,
        kind: "room",
        archived: false,
        data,
      });
      room = res.item;
      records = [room, ...records.filter((r) => r.kind !== "room")];
      finish();
    } catch (e) {
      if (!sheet.open) inventory();
      const error = sheet.querySelector(".notice");
      error.textContent = e.message + " 本次布置仍保留，可先复制或放弃。";
      btn(error, "下载本次布置", () => {
        const a = document.createElement("a");
        a.download = "room-layout.json";
        a.href = URL.createObjectURL(
          new Blob([JSON.stringify(state)], { type: "application/json" }),
        );
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2500);
      });
      btn(error, "放弃并重新读取", () => {
        discard();
        refresh();
      });
    } finally {
      busy = false;
      dock.inert = sheet.inert = false;
    }
  }
  function heading(text, done = commit) {
    sheet.replaceChildren();
    btn(sheet, "完成", done, { className: "done" });
    el(sheet, "h2", text);
    el(sheet, "div", "", { className: "notice" });
    if (!sheet.open) sheet.showModal();
  }
  function group(cls) {
    return el(sheet, "div", null, { className: cls });
  }
  function options(values, attr, apply, cls = "picks") {
    const row = group(cls);
    for (const [k, label] of Object.entries(values)) {
      const b = btn(row, label, () => apply(k));
      b.dataset.attr = attr;
      b.dataset.value = k;
      if (cls.includes("tiles")) {
        const im = new Image();
        im.src = images.get(k).src;
        im.alt = "";
        b.prepend(im);
      }
    }
  }
  function update() {
    for (const b of sheet.querySelectorAll("[data-attr]")) {
      b.setAttribute(
        "aria-pressed",
        String(String(state[b.dataset.attr]) === b.dataset.value),
      );
    }
  }
  function toggles(map) {
    const row = group("switches");
    for (const [k, label] of Object.entries(map)) {
      const b = btn(row, label, () => change({ [k]: !state[k] }));
      b.dataset.attr = k;
      b.dataset.value = "true";
    }
  }
  function open(which) {
    if (!begin(which)) return;
    if (which === "room") {
      heading("窗外与灯光");
      options(skies, "sky", (sky) => change({ sky }), "tiles");
      options(modes, "period", (period) => {
        const [sky, , , fl, dl] = cfg.states[period];
        change({ period, sky, floorlamp: !!fl, deskLamp: !!dl });
      });
      toggles({ floorlamp: "落地灯", deskLamp: "台灯", closed: "合帘" });
      const details = el(sheet, "details");
      el(details, "summary", "亮度与动态");
      const power = field(details, "灯光亮度", state.power, null, "range");
      power.oninput = () => change({ power: +power.value });
      const motion = field(
        details,
        "关闭天气动画",
        state.still,
        null,
        "checkbox",
      );
      motion.onchange = () => change({ still: motion.checked });
    } else {
      heading("林丢丢");
      options(pets, "pose", (pose) => change({ pose }), "tiles pets");
      const row = group("links");
      btn(row, "姿态随时段", () => change({ pose: "auto" }), {
        id: "autoPose",
      });
      btn(row, "位置随时段", () => change({ slot: "auto" }), {
        id: "autoSlot",
      });
      for (const [k, v] of [
        ["#autoPose", "pose"],
        ["#autoSlot", "slot"],
      ]) {
        $(k).dataset.attr = v;
        $(k).dataset.value = "auto";
      }
      options(
        { 1: "地毯左侧", 0: "地毯右侧" },
        "slot",
        (slot) => change({ slot: +slot }),
        "links",
      );
      const bed = field(sheet, "在另一侧保留空窝", state.bed, null, "checkbox");
      bed.onchange = () => change({ bed: bed.checked });
    }
    update();
  }
  function inventory() {
    heading("布置小屋", () => sheet.close());
    const list = group("links");
    for (const [k, label] of Object.entries(namesR)) {
      if (!rect(k)) continue;
      const b = btn(
        list,
        label + (state.stored.includes(k) ? " · 取出" : ""),
        () => {
          if (state.stored.includes(k)) storeItem(k);
          pick = k;
          sheet.close();
          navigation();
          render();
        },
      );
      const im = new Image();
      im.src = images.get(k).src;
      im.alt = "";
      b.prepend(im);
    }
    if (kind === "wide") {
      for (const key of ["photo", "note"]) {
        if (state.stored.includes(key)) continue;
        const slider = field(sheet, namesR[key] + "倾角", 0, null, "range");
        slider.min = -12;
        slider.max = 12;
        slider.value = state.angles[key];
        let started = false;
        slider.oninput = () => {
          if (!started) stash();
          started = true;
          state.angles[key] = Number(slider.value);
          navigation();
          render();
        };
        slider.onchange = () => {
          started = false;
        };
      }
    }
    const actions = group("links");
    btn(actions, "恢复初始摆放", () => {
      stash();
      state.positions = { wide: {}, tall: {} };
      state.angles = { photo: 0, note: 0 };
      state.stored = [];
      render();
      navigation();
      sheet.close();
    });
    btn(actions, "放弃修改", discard);
  }
  function menu() {
    heading("共读小屋", () => sheet.close());
    const links = group("links");
    for (const [k, label] of Object.entries({
      recent: "继续阅读",
      collection: "收藏柜",
      note: "软木板与照片",
      dog: "林丢丢",
      decor: "摆件与相册",
      excerpt: "书摘画廊",
      wish: "愿望单",
      round: "重读记录",
      room: "窗景与灯光",
    }))
      btn(links, label, () => {
        sheet.close();
        go(k);
      });
    if (document.fullscreenEnabled)
      btn(links, document.fullscreenElement ? "退出全屏" : "全屏", () => {
        sheet.close();
        document.fullscreenElement
          ? document.exitFullscreen()
          : document.documentElement.requestFullscreen();
      });
    btn(links, "原版小屋", () => location.assign("/study?room=classic"));
  }
  function activate(k) {
    if (!k || busy) return;
    if (editing) {
      if (namesR[k]) {
        pick = k;
        navigation();
        render();
      }
      return;
    }
    if (k === "deskLamp" || k === "floorlamp" || k === "open") {
      const attr = k === "open" ? "closed" : k;
      if (begin("quick")) {
        change({ [attr]: !state[attr] });
        commit();
      }
    } else if (actions[k]) go(actions[k]);
  }
  function point(e) {
    const r = canvas.getBoundingClientRect();
    return [
      ((e.clientX - r.left) * W) / r.width,
      ((e.clientY - r.top) * H) / r.height,
    ];
  }
  function moveItem(key, x, y) {
    const tall = kind === "tall",
      [, a, b, w, h] = D.layers.find((v) => v[0] === key);
    let zones = tall
      ? [
          [314, 625, 1343, 1419],
          [104, 831, 623, 659],
        ]
      : [
          [563, 924, 756, 824],
          [400, 1141, 536, 561],
        ];
    if (key === "pillow")
      zones = tall ? [[250, 712, 1190, 1255]] : [[410, 1045, 687, 746]];
    if (key === "photo" || key === "note") zones = [[1257, 1476, 200, 248]];
    const z = zones.find(
      ([l, r, u, v]) =>
        x + w / 2 >= l - 50 &&
        x + w / 2 <= r + 50 &&
        y + h >= u - 85 &&
        y + h <= v + 85,
    );
    if (!z) return false;
    state.positions[kind][key] = [
      Math.round(clamp(x, z[0], z[1] - w) - a),
      Math.round(clamp(y + h, z[2], z[3]) - h - b),
    ];
    return true;
  }
  function cancelDrag() {
    if (!held) return;
    clearTimeout(held.timer);
    if (held.moving) state = held.before;
    held = null;
    render();
  }
  canvas.onpointerdown = (e) => {
    if (busy || !active || held || e.button !== 0) return;
    const [x, y] = point(e),
      k = find(x, y);
    if (!k) return;
    canvas.setPointerCapture(e.pointerId);
    const a = (held = {
      id: e.pointerId,
      x,
      y,
      k,
      start: rect(k),
      before: structuredClone(state),
    });
    if (!editing)
      a.timer = setTimeout(() => {
        a.long = true;
        startEdit(namesR[k] ? k : "flowers");
      }, 420);
    else activate(k);
  };
  canvas.onpointermove = (e) => {
    const [x, y] = point(e);
    if (!held) {
      const k = find(x, y);
      canvas.title = labels[k] || "";
      canvas.style.cursor =
        editing && namesR[k] ? "grab" : k ? "pointer" : "default";
      return;
    }
    const a = held;
    if (a.id !== e.pointerId) return;
    if (!a.moving && Math.hypot(x - a.x, y - a.y) < 6) return;
    clearTimeout(a.timer);
    if (!editing || !namesR[a.k]) {
      a.skip = true;
      return;
    }
    a.moving = true;
    a.valid = moveItem(a.k, a.start[0] + x - a.x, a.start[1] + y - a.y);
    render(false);
  };
  canvas.onpointerup = (e) => {
    if (!held || held.id !== e.pointerId) return;
    const a = held;
    held = null;
    clearTimeout(a.timer);
    if (a.moving) {
      if (!a.valid) {
        state = a.before;
        message("请放在桌面、窗台或原来的家具上");
      } else {
        undo.push(a.before);
        dirty = true;
      }
      navigation();
      render();
    } else if (!a.long && !a.skip) activate(a.k);
  };
  canvas.onpointercancel = cancelDrag;
  sheet.oncancel = (e) => {
    e.preventDefault();
    if (editing) sheet.close();
    else discard();
  };
  sheet.onpointerdown = (e) => {
    if (e.target !== sheet) return;
    const r = sheet.getBoundingClientRect();
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    ) {
      if (editing) sheet.close();
      else discard();
    }
  };
  window.addEventListener("beforeunload", (e) => {
    if (dirty) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  window.addEventListener("keydown", (e) => {
    if (!editing || sheet.open || busy) return;
    if (e.key === "Escape") return discard();
    if (
      !e.key.startsWith("Arrow") ||
      !rect(pick) ||
      state.stored.includes(pick)
    )
      return;
    e.preventDefault();
    const [x, y] = rect(pick);
    const prev = structuredClone(state);
    if (
      moveItem(
        pick,
        x + (e.key === "ArrowRight" ? 8 : e.key === "ArrowLeft" ? -8 : 0),
        y + (e.key === "ArrowDown" ? 8 : e.key === "ArrowUp" ? -8 : 0),
      )
    ) {
      undo.push(prev);
      dirty = true;
      navigation();
      render();
    }
  });
  $("#home").onclick = () => (editing ? inventory() : menu());
  $("#arrange").onclick = () => (editing ? commit() : startEdit());
  sheet.addEventListener("close", () => {
    if (!mode && !panel.open && !sheet.open) sheet.replaceChildren();
  });
  async function init() {
    try {
      const res = await fetch(root + "layout.json");
      cfg = await res.json();
      layout();
      const ids = new Set([
        bgKey(),
        ...Object.keys(skies),
        ...Object.keys(pets),
        "soft",
        "paws",
        "closed",
        ...cfg.wide.layers.map((r) => r[0]),
        ...cfg.tall.layers.map((r) => r[0]),
      ]);
      await Promise.all([refresh(), ...Array.from(ids, (k) => fetchLayer(k))]);
      await resize();
      active = true;
      reduced.addEventListener("change", () => render());
      loading.textContent = "";
      sync();
      window.addEventListener("resize", resize);
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
          cancelAnimationFrame(raf);
          raf = 0;
        } else render();
      });
      for (const name of ["playing", "pause", "ended"])
        audio.addEventListener(name, () => render());
      if (location.hash) go(location.hash.slice(1));
    } catch (e) {
      loading.textContent = "小屋载入失败 ";
      btn(loading, "重试", () => location.reload());
      btn(loading, "原版小屋", () => location.assign("/study?room=classic"));
      console.error(e);
    }
  }
  window.roomUI = { sync, open };
  init();
})();
