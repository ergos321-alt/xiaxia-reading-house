"use strict";
const $ = (s) => document.querySelector(s),
  panel = $("#panel"),
  editor = $("#editor"),
  frame = $("#inside"),
  things = $("#things"),
  player = $("#player"),
  audio = $("audio");
const names = {
  library: "书架",
  wish: "愿望单",
  room: "窗景与灯光",
  decor: "摆件与相册",
  note: "便签与邀请",
  collection: "收藏柜",
  excerpt: "书摘画廊",
  journal: "共读手账",
  music: "唱片机",
  letter: "信箱",
  round: "重读",
  menu: "小屋入口",
};
let records = [],
  books = [],
  progress = [],
  editing = false,
  current = "",
  drag = null,
  shuffle = false,
  track,
  queue = [],
  filter = "";
const hidden = (r) =>
  JSON.parse(localStorage.getItem("study-paper") || "{}").spoilers === "开启" &&
  r.author === "xiaxia" &&
  ["excerpt", "note", "collection", "decor", "journal", "reply"].includes(
    r.kind,
  );
const type = (kind, all = false) =>
  records.filter((r) => !hidden(r) && r.kind === kind && (all || !r.archived));
const media = (id) => "/api/study/media/" + encodeURIComponent(id);
const icon = (r) => (r.author === "user" ? "🐶" : "🐱");
function el(root, tag, text, attrs = {}) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  Object.assign(node, attrs);
  root.append(node);
  return node;
}
function btn(root, label, action, attrs = {}) {
  return el(root, "button", label, { onclick: action, ...attrs });
}
function message(e) {
  const t = $("output");
  t.textContent = e.message || String(e);
  setTimeout(() => (t.textContent = ""), 5500);
}
window.onunhandledrejection = (e) => {
  message(e.reason);
  if (editor.open || panel.open) alert(e.reason.message);
};
async function api(path, body) {
  const opt =
    body instanceof FormData
      ? { method: "POST", body }
      : body
        ? {
            method: "POST",
            body: JSON.stringify(body),
            headers: { "Content-Type": "application/json" },
          }
        : {};
  const r = await fetch("/api/" + path, opt),
    d = await r.json();
  if (!r.ok)
    throw Error(
      r.status === 409 ? "已有更新，请重新打开后核对。" : d.error || "读取失败",
    );
  return d;
}
async function refresh() {
  const list = [];
  let page;
  do {
    page = await api("study?limit=100&offset=" + list.length);
    list.push(...page.items);
  } while (page.more);
  records = list.filter((r) => !hidden(r));
  books = (await api("books")).books;
  progress = (await api("study/progress")).books;
  draw();
}
async function save(kind, data, old = {}, extra = {}) {
  const r = await api("study", {
    id: crypto.randomUUID(),
    ...old,
    kind,
    data,
    ...extra,
  });
  await refresh();
  return r.item;
}
function openBook(path) {
  panel.close();
  frame.src = path;
  frame.hidden = false;
  frame.onload = () => {
    try {
      const w = frame.contentWindow;
      if (w.location.pathname === "/study") {
        frame.hidden = true;
        frame.removeAttribute("src");
        refresh();
      }
      if (w.location.pathname === "/login") {
        audio.pause();
        location.replace("/login");
      }
    } catch {
      frame.hidden = true;
    }
  };
}
function piece(r, x, y, style, img, text, click) {
  const b = btn(things, img ? "" : text, click, {
    className: "piece " + style,
    title: text,
  });
  Object.assign(b.style, { left: x + "%", top: y + "%" });
  if (img) el(b, "img", null, { src: img, alt: text, draggable: false });
  if (r?.data.flower && !r.data.media && !r.book_id)
    b.style.filter =
      {
        玫瑰: "sepia(1) saturate(4) hue-rotate(295deg)",
        蓝铃: "sepia(.8) saturate(3) hue-rotate(175deg)",
      }[r.data.flower] || "none";
  if (editing && r) {
    b.style.touchAction = "none";
    b.onpointerdown = (e) => {
      drag = b;
      b.setPointerCapture(e.pointerId);
    };
    b.onpointermove = (e) => {
      if (drag !== b) return;
      const rect = $("#stage").getBoundingClientRect();
      x = Math.min(
        91,
        Math.max(0, (100 * (e.clientX - rect.left)) / rect.width - 3),
      );
      y = Math.min(
        82,
        Math.max(0, (100 * (e.clientY - rect.top)) / rect.height - 5),
      );
      b.style.left = x + "%";
      b.style.top = y + "%";
    };
    b.onpointercancel = () => (drag = null);
    b.onpointerup = async () => {
      if (drag === b) {
        drag = null;
        await save(r.kind, { ...r.data, x, y }, r);
      }
    };
    b.onclick = null;
  }
}
function draw() {
  if ($("#room")) return window.roomUI?.sync();
  const d = type("room")[0]?.data || {},
    now = new Date(),
    hour = now.getHours();
  const season =
    d.scene && d.scene !== "随时间"
      ? d.scene
      : ["冬日雪景", "春日破晓", "夏夜萤火", "秋日黄昏"][
          Math.floor(((now.getMonth() + 1) % 12) / 3)
        ];
  const lake = $("#lake");
  lake.classList.toggle("closed", !!d.closed);
  lake.style.filter =
    {
      春日破晓: "brightness(1.35) sepia(.34)",
      秋日黄昏: "sepia(.72) saturate(1.6)",
      雨夜: "brightness(.5) grayscale(.45)",
      夏夜萤火: "hue-rotate(-25deg) brightness(.72)",
    }[season] || "none";
  lake.replaceChildren();
  if (
    !d.closed &&
    !d.still &&
    !season.startsWith("春") &&
    !season.startsWith("秋")
  )
    for (let i = 0; i < 54; i++) {
      const p = el(lake, "i");
      Object.assign(p.style, {
        left: Math.random() * 100 + "%",
        animationDelay: -Math.random() * 10 + "s",
      });
      if (season === "雨夜")
        Object.assign(p.style, {
          height: "22px",
          width: "1px",
          animationDuration: ".86s",
          opacity: 0.46,
        });
      if (season === "夏夜萤火")
        Object.assign(p.style, {
          background: "#fff684",
          animationDirection: "reverse",
          boxShadow: "0 0 9px 3px #ffc140",
        });
    }
  const power = d.off ? 0 : (d.power ?? 72) / 100;
  $("#shade").style.backgroundColor =
    "rgba(16,24,43," + (0.63 - 0.6 * power) + ")";
  if (!d.scene || d.scene === "随时间")
    lake.style.filter =
      lake.style.filter.replace("none", "") +
      " brightness(" +
      (hour < 6 || hour > 18 ? 0.65 : hour < 9 || hour > 16 ? 0.88 : 1.18) +
      ")";

  things.replaceChildren();
  for (const [id, x, y, w, h, label, visible] of [
    ["library", 5, 11, 28, 29, "书架", 1],
    ["room", 44, 6, 22, 23, "窗景", 1],
    ["room", 66, 20, 11, 18, "灯光"],
    ["room", 2, 41, 11, 24, "台灯"],
    ["journal", 16, 54, 32, 19, "沙发 · 手账"],
    ["music", 81, 35, 17, 17, "唱片机", 1],
    ["note", 80, 10, 18, 23, "软木板"],
    [
      "letter",
      89,
      64,
      8,
      11,
      type("letter").some((r) => r.author === "xiaxia" && !r.data.read)
        ? "有新信"
        : "信箱",
      type("letter").some((r) => r.author === "xiaxia" && !r.data.read),
    ],
    ["collection", 74, 54, 13, 20, "收藏柜"],
    ["dog", 76, 82, 17, 12, "丢丢"],
    ["recent", 36, 73, 24, 13, "继续阅读", 1],
  ]) {
    const b = btn(things, "", () => go(id), {
      className: "hot" + (visible ? " show" : ""),
      title: label,
    });
    Object.assign(b.style, {
      left: x + "%",
      top: y + "%",
      width: w + "%",
      height: h + "%",
    });
    el(b, "span", label);
  }
  const b = books.find((b) => b.id === progress.find((p) => p.last_read)?.id);
  if (b) piece(null, 49, 69, "book", b.cover_url, b.title, () => go("recent"));
  if (!type("decor", true).length)
    piece(null, 58, 61, "decor", "/study/art/vase.svg", "换花", () =>
      edit("decor"),
    );
  for (const [i, r] of records
    .filter((r) => !r.archived && ["decor", "note"].includes(r.kind))
    .entries()) {
    const d = r.data,
      book = books.find((b) => b.id === r.book_id),
      img = d.media
        ? media(d.media)
        : r.kind === "decor"
          ? book?.cover_url || "/study/art/vase.svg"
          : null;
    piece(
      r,
      d.x ?? (r.kind === "decor" ? 58 : 81 + (i % 2) * 8),
      d.y ?? (r.kind === "decor" ? 61 : 13 + (i % 3) * 4),
      d.media ? "frame" : r.kind,
      img,
      d.text || d.title || book?.title || "摆件",
      () => edit(r.kind, r),
    );
  }
}
function dialog(box, title) {
  const root = box.querySelector("section");
  root.replaceChildren();
  el(root, "h2", title);
  if (!box.open) box.showModal();
  return root;
}
function field(root, label, val = "", choices, type = "text") {
  const l = el(root, "label", label + " "),
    n = el(l, choices ? "select" : type === "area" ? "textarea" : "input");
  if (choices)
    for (const c of choices)
      n.add(new Option(...(Array.isArray(c) ? c : [c, c])));
  else if (type !== "area") n.type = type;
  if (type === "checkbox") n.checked = !!val;
  else n.value = val ?? "";
  return n;
}
function settings(root) {
  const r = type("room")[0],
    d = r?.data || {};
  const scene = field(root, "窗外", d.scene || "随时间", [
    "随时间",
    "春日破晓",
    "夏夜萤火",
    "秋日黄昏",
    "冬日雪景",
    "雨夜",
  ]);
  const closed = field(root, "合上窗帘", d.closed, null, "checkbox"),
    still = field(root, "关闭动态", d.still, null, "checkbox"),
    off = field(root, "熄灯", d.off, null, "checkbox"),
    power = field(root, "亮度", d.power ?? 72, null, "range");
  for (const [name, v] of [
    ["晨间", 96],
    ["暖灯", 72],
    ["深夜", 18],
  ])
    btn(root, name, () => {
      power.value = v;
      off.checked = false;
    });
  btn(root, "保存", async () => {
    await save(
      "room",
      {
        ...d,
        scene: scene.value,
        closed: closed.checked,
        still: still.checked,
        off: off.checked,
        power: +power.value,
      },
      r,
    );
    panel.close();
  });
  el(root, "hr");
  btn(root, "摆件与相册", () => go("decor"));
  btn(root, editing ? "结束移动" : "移动摆件和便签", () => {
    editing = !editing;
    draw();
    panel.close();
    $("header button").textContent = editing ? "移动中 · 设置" : "⚙　布置";
  });
}
async function go(route) {
  const [kind, book] = route.split("/");
  if (window.roomUI && ["dog", "room"].includes(kind)) {
    panel.close();
    return window.roomUI.open(kind);
  }
  if (kind === "library") return openBook("/library");
  if (kind === "recent") {
    const last = (row) => row.current?.user?.updated_at || row.last_read;
    const p = progress
      .filter(last)
      .sort((a, b) => last(b).localeCompare(last(a)))[0];
    const id = p?.current?.user?.round_id;
    return openBook(
      p ? "/reader/" + p.id + (id ? "?round=" + id : "") : "/library",
    );
  }
  if (kind === "dog") return message("丢丢翻了个身，尾巴轻轻拍了两下地毯。");
  current = kind;
  player.hidden = kind !== "music";
  if (!Object.hasOwn(names, kind)) return;
  panel.classList.remove("life")
  if (window.life?.pages[kind] && !book) return life.show(kind)
  const root = dialog(panel, names[kind]);
  if (kind === "room") return settings(root);
  if (kind === "menu") {
    btn(root, "继续阅读", () => go("recent"));
    btn(root, "丢丢", () => {
      panel.close();
      go("dog");
    });
    for (const k of Object.keys(names))
      if (k !== "menu") btn(root, names[k], () => go(k));
    return;
  }
  if (kind === "music") {
    player.hidden = false;
    el(root, "a", "打开 Spotify ↗", {
      href: "https://open.spotify.com/",
      target: "_blank",
      rel: "noopener noreferrer",
    });
    el(
      root,
      "p",
      "上传有权播放的 MP3 / WAV，点曲目启动。Spotify 链接由外部应用播放。",
    );
  }
  if (kind === "journal" && $("#room"))
    btn(root, "软木板与照片", () => go("note"));
  if (kind === "journal")
    for (const p of progress
      .filter((p) => p.last_read || p.ai_chapter)
      .slice(0, 3)) {
      el(
        root,
        "p",
        (books.find((b) => b.id === p.id)?.title || "") +
          "　🐶 " +
          (p.user_chapter || "—") +
          "　🐱 " +
          (p.ai_chapter || "—"),
      );
    }
  if (kind !== "excerpt")
    btn(root, kind === "letter" ? "写一封信" : "＋ 添加", () =>
      edit(kind, undefined, book),
    );
  if (book) return edit(kind, undefined, book);
  const search = field(root, "搜索", ""),
    stored = field(root, "查看收纳", false, null, "checkbox"),
    list = el(root, "div");
  function show() {
    list.replaceChildren();
    const rows = type(kind, true)
      .filter(
        (r) =>
          r.archived === stored.checked &&
          JSON.stringify(r.data)
            .toLowerCase()
            .includes(search.value.toLowerCase()),
      )
      .sort((a, b) => (a.data.rank || 0) - (b.data.rank || 0));
    if (!rows.length)
      el(
        list,
        "p",
        kind === "excerpt"
          ? "在书页选中文字，制作第一张书摘。"
          : "这里还没有记录。",
      );
    for (const r of rows) card(list, r);
  }
  search.oninput = stored.onchange = show;
  show();
}
function card(list, r) {
  const d = r.data,
    k = r.kind,
    a = el(list, "article");
  if (k === "letter" && r.author === "user")
    el(a, "time", d.read ? "对方已读 · " : "已寄出 · ");
  el(
    a,
    "time",
    icon(r) +
      " " +
      new Date(r.created_at).toLocaleString() +
      " · v" +
      r.version,
  );
  el(a, "h3", d.title || d.date || "");
  if (k === "letter" && r.author === "xiaxia" && !d.read) {
    btn(a, "阅读新信", async () => {
      await save(k, d, r, { read: true });
      go(k);
    });
    return;
  }
  if (d.output || (d.media && k !== "music" && !d.audio))
    el(a, "img", null, {
      src: media(d.output || d.media),
      alt: d.title || "图片",
    });
  if ((k === "music" || d.audio) && d.media)
    btn(a, "▶ " + (d.title || "播放"), () => play(r));
  if (d.text) el(a, "p", d.text);
  if (d.tags) el(a, "p", "〔 " + d.tags + " 〕");
  for (const block of Array.isArray(d.blocks) ? d.blocks : []) {
    const ref = records.find((i) => i.id === block.id);
    if (ref) {
      el(a, "p", ref.data.title || ref.data.text);
      if (
        ref.kind !== "music" &&
        !ref.data.audio &&
        (ref.data.output || ref.data.media)
      )
        el(a, "img", null, { src: media(ref.data.output || ref.data.media) });
      if (ref.kind === "music")
        btn(a, block.heard ? "♫ 播放过" : "♫ 手选音乐", () => go("music"));
    } else el(a, "p", block.text);
  }
  if (/^https:\/\//i.test(d.link))
    el(a, "a", "打开链接 ↗", {
      href: d.link,
      target: "_blank",
      rel: "noopener noreferrer",
    });
  if (k === "round" && r.book_id && !r.archived)
    btn(a, "进入本轮", () =>
      openBook("/reader/" + r.book_id + "?round=" + r.id),
    );
  if (k === "collection" && d.source)
    btn(a, "制作书摘", () => {
      panel.close();
      window.studio(d.source, r.book_id);
    });
  if (r.book_id && k !== "round")
    btn(a, books.find((b) => b.id === r.book_id)?.title || "打开书", () =>
      openBook(
        "/reader/" +
          r.book_id +
          (d.source?.chapter_id
            ? "?engine=legacy&chapter_id=" +
              encodeURIComponent(d.source.chapter_id) +
              "&block=" +
              encodeURIComponent(d.source.start_block_id || "")
            : ""),
      ),
    );
  if (k === "letter" && r.parent) {
    const prev = records.find((x) => x.id === r.parent);
    if (prev) el(a, "p", "回复 · " + (prev.data.title || prev.created_at));
  }
  if (k === "letter") {
    btn(a, "回信", () => edit(k, undefined, null, r.id));
    return;
  }
  if (k === "excerpt") {
    el(a, "a", "下载图片", {
      href: media(d.output),
      download: d.format==="jpg"?"书摘.jpg":"书摘.png",
    });
    btn(a, "永久删除", async () => {
      if(await eraseStudyImage("excerpt",r.id,r.version)){await refresh();go("excerpt")}
    });
    btn(a, "重编 / 导出", () => {
      panel.close();
      window.studio(d.source, r.book_id, r);
    });
  } else btn(a, "编辑", () => edit(k, r));
  if ((d.media && k !== "music" && !d.audio) || d.output)
    btn(a, "放入相框", async () => {
      await save("decor", {
        media: d.output || d.media,
        x: 60,
        y: 28,
        title: d.title,
      });
      panel.close();
    });
  if (k !== "collection")
    btn(a, "收藏", async () => {
      await save(
        "collection",
        { ...d, audio: k === "music", media: d.output || d.media },
        undefined,
        { book_id: r.book_id, parent: r.id },
      );
      go("collection");
    });
  btn(a, r.archived ? "取出" : "收纳", async () => {
    await save(k, d, r, { archived: !r.archived });
    go(k);
  });
  btn(a, "历史", async () => {
    const root = dialog(editor, "历史版本");
    for (const item of (await api("study?history=" + r.id)).items) {
      el(
        root,
        "p",
        item.editor +
          " · " +
          item.created_at +
          " · " +
          JSON.stringify(item.data),
      );
      btn(root, "恢复此版", async () => {
        await save(k, item.data, r);
        editor.close();
        go(k);
      });
    }
  });
}
function edit(kind, r, book, parent) {
  editor.dataset.kind=kind;
  const root = dialog(editor, names[kind]),
    d = r?.data || {};
  const title = field(root, kind === "wish" ? "书名" : "标题", d.title),
    text = field(
      root,
      kind === "wish" ? "作者与理由" : "内容 / 故事",
      d.text,
      null,
      "area",
    );
  const fields = {};
  if(kind==="collection")fields.category=field(root,"分类",d.category|| (d.audio?"track":d.media?"photo":"text"),[["文字","text"],["摘句","quote"],["照片","photo"],["绘画","art"],["音乐","track"],["纪念物","object"]])
  if (kind !== "letter") {
    if (kind === "round") {
      fields.shared = field(root, "共同重读", d.shared, null, "checkbox");
      fields.shared.disabled = !!r;
    }
    if (kind === "music")
      fields.format = field(root, "类型", d.format || "单曲", [
        "单曲",
        "专辑",
        "歌单",
      ]);
    fields.tags = field(
      root,
      kind === "music" ? "歌单名称（同名曲目连播）" : "专题 / 标签",
      d.tags,
    );
    fields.rank = field(root, "顺序", d.rank || 0, null, "number");
    fields.link = field(root, "HTTPS 链接", d.link);
  }
  const related = field(root, "关联书", r?.book_id || book || "", [
    ["无", ""],
    ...books.map((b) => [b.title, b.id]),
  ]);
  related.disabled = !!r?.book_id;
  if (["note", "decor"].includes(kind)) {
    fields.x = field(
      root,
      "横向 %",
      d.x ?? (kind === "note" ? 82 : 58),
      null,
      "number",
    );
    fields.y = field(
      root,
      "纵向 %",
      d.y ?? (kind === "note" ? 15 : 61),
      null,
      "number",
    );
  }
  let file;
  if (!["letter", "wish", "round"].includes(kind)) {
    if (kind === "decor") {
      const flowers = field(root, "花色", d.flower || "白雏菊", [
        "白雏菊",
        "玫瑰",
        "蓝铃",
      ]);
      fields.flower = flowers;
    }
    file = field(root, kind === "music" ? "音频" : "照片", "", null, "file");
    file.accept =
      kind === "music"
        ? "audio/mpeg,audio/wav"
        : "image/png,image/jpeg,image/webp";
  }
  const cover=kind==="music"?field(root,"封套图片","",null,"file"):null
  if(cover)cover.accept="image/jpeg,image/png,image/webp"
  const blocks = structuredClone(d.blocks || []);
  if (kind === "journal") {
    if (track && audio.played.length)
      btn(root, "插入刚刚播放的音乐", () => {
        blocks.push({ id: track.id, heard: true });
        update();
      });
    fields.date = field(root, "日期", d.date || new Intl.DateTimeFormat("sv-SE").format(new Date()), null, "date");
    const ref = field(root, "插入引用", "", [
      ["选择内容", ""],
      ...records
        .filter((i) =>
          ["collection", "music", "decor", "excerpt", "round", "note"].includes(
            i.kind,
          ),
        )
        .map((i) => [
          names[i.kind] + " · " + (i.data.title || i.data.text || i.id),
          i.id,
        ]),
    ]);
    const wrap = el(root, "div");
    function update() {
      wrap.replaceChildren();
      blocks.forEach((b, i) => {
        const row = el(wrap, "div");
        if(b.media)el(row,'img',null,{src:media(b.media)})
        else if (b.id)
          el(
            row,
            "span",
            records.find((t) => t.id === b.id)?.data.title || b.id,
          );
        else
          field(row, "段落", b.text, null, "area").oninput = (e) =>
            (b.text = e.target.value);
        btn(row, "↑", () => {
          if (i) blocks.splice(i - 1, 0, ...blocks.splice(i, 1));
          update();
        });
        btn(row, "移除", () => {
          blocks.splice(i, 1);
          update();
        });
      });
    }
    const addImage=field(root,"插入照片", "",null,"file")
    addImage.accept="image/jpeg,image/webp,image/png"
    addImage.onchange=async()=>{if(!addImage.files.length)return;const fd=new FormData();fd.append("file",addImage.files[0]);const m=await api("study/media",fd);blocks.push({media:m.id});addImage.value="";update()}
    btn(root, "＋ 引用", () => {
      if (ref.value) blocks.push({ id: ref.value });
      update();
    });
    btn(root, "＋ 段落", () => {
      blocks.push({ text: "" });
      update();
    });
    update();
  }
  const id = r?.id || crypto.randomUUID();
  btn(root, "保存", async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    try {
      const data = { ...d, title: title.value, text: text.value };
      for (const [k, f] of Object.entries(fields))
        data[k] =
          f.type === "checkbox"
            ? f.checked
            : f.type === "number"
              ? Number(f.value)
              : f.value;
      if (kind === "journal") data.blocks = blocks;
      if(cover?.files.length){const fd=new FormData();fd.append("file",cover.files[0]);data.cover=(await api("study/media",fd)).id}
      if (file?.files.length) {
        const fd = new FormData();
        fd.append("file", file.files[0]);
        const m = await api("study/media", fd);
        data.media = m.id;
        if (!data.title) data.title = file.files[0].name;
      }
      if (kind === "round" && !related.value) throw Error("请选择重读的书");
      await save(kind, data, r, {
        id,
        parent: r?.parent || parent,
        book_id: related.value || null,
      });
      editor.close();
      go(kind);
    } finally {
      b.disabled = false;
    }
  });
}
async function play(r) {
  track = r;
  queue = type("music").filter(
    (t) => t.data.media && t.data.tags === r.data.tags,
  );
  audio.src = media(r.data.media);
  await audio.play();
  $("#disc").title = r.data.title;
  $(".song strong").textContent = r.data.title || "本地音频";
}
function step(n) {
  if (queue.length)
    play(
      queue[
        shuffle
          ? Math.floor(Math.random() * queue.length)
          : (queue.findIndex(t=>t.id===track.id) + n + queue.length) % queue.length
      ],
    );
  else message("先选择一首曲目");
}
audio.onplaying = () => {
  player.classList.add("playing");
  $("#disc").textContent = "Ⅱ ♫";
};
audio.onpause = () => {
  player.classList.remove("playing");
  $("#disc").textContent = "♫";
};
audio.onended = () => step(1);
audio.onerror = () => message("无法解码或读取音频");
$("#prev").onclick = () => step(-1);
$("#next").onclick = () => step(1);
$("#mix").onclick = (e) =>
  e.target.classList.toggle("active", (shuffle = !shuffle));
$("#loop").onclick = (e) =>
  e.target.classList.toggle("active", (audio.loop = !audio.loop));
document
  .querySelectorAll("[data-go]")
  .forEach((b) => (b.onclick = () => go(b.dataset.go)));
document
  .querySelectorAll(".close")
  .forEach((b) => (b.onclick = () => b.closest("dialog").close()));
if ($("#full"))
  $("#full").onclick = () =>
    document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen();
window.onmessage = async (e) => {
  if (e.origin === location.origin && e.source === frame.contentWindow &&
      (e.data?.refreshPrints || e.data?.study === "excerpt")) {
    await refresh();
    if (e.data?.refreshPrints) return;
  }
  if (
    e.origin === location.origin &&
    e.source === frame.contentWindow &&
    typeof e.data?.study === "string"
  )
    go(e.data.study);
};
const main = $("main");
if (!$("#room")) main.scrollLeft = (main.scrollWidth - main.clientWidth) / 2;
if (!$("#room")) main.scrollTop = (main.scrollHeight - main.clientHeight) / 2;
function enterStudy() {
  return refresh().then(() => {
    if (location.hash) go(location.hash.slice(1));
  });
}
if (!$("#room")) enterStudy();
setInterval(() => {
  if (
    !document.hidden &&
    frame.hidden &&
    !panel.open &&
    !editor.open &&
    !editing
  )
    refresh();
}, 60000);
