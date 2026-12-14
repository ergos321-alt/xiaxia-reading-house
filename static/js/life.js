"use strict";
window.life = (() => {
  const pages = {},
    find = (id) => records.find((r) => r.id === id),
    art = (k) => "/study/r2/" + k + ".webp",
    pic = (a, src, alt = "") => el(a, "img", null, { src, alt }),
    label = (r) => r.data.title || r.data.text || names[r.kind],
    date = (v) =>
      new Date(v).toLocaleDateString("zh-CN", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }),
    node = (a, c) => el(a, "div", null, { className: c });
  function show(k) {
    panel.classList.add("life");
    panel.dataset.page = k;
    panel.scrollTop = 0;
    const root = dialog(
      panel,
      {
        note: "窗边的留言",
        decor: "摆件储藏室",
        letter: "私人信箱",
        music: "正在播放",
        round: "重读记录",
      }[k] || names[k],
    );
    const head = node(root, "lifeHead");
    root.prepend(head);
    btn(head, "‹　共读小屋", () => panel.close());
    el(head, "small", "林知夏　 /　 张先生");
    return pages[k](root);
  }
  function detail(r, back = () => go(r.kind)) {
    const d = r.data,
      root = dialog(editor, d.title || names[r.kind]);
    editor.dataset.kind = "item";
    const src = d.output || d.media;
    if (src && !d.audio && r.kind !== "music") {
      const image = pic(root, media(src), label(r));
      image.onclick = () => image.classList.toggle("fullPhoto");
    }
    if (d.text) el(root, "p", d.text);
    if (d.tags) el(root, "small", d.tags);
    if (/^https:\/\//.test(d.link))
      el(root, "a", "打开链接", {
        href: d.link,
        target: "_blank",
        rel: "noopener noreferrer",
      });
    const row = node(root, "actions");
    const action = (name, fn) =>
      btn(row, name, async () => {
        editor.close();
        await fn();
      });
    if (r.book_id) action("回原书", () => source(r));
    if (r.kind === "excerpt" || d.source)
      action("重编 / 导出", () =>
        window.studio(
          d.source,
          r.book_id,
          r.kind === "excerpt" ? r : undefined,
        ),
      );
    if (d.output)
      el(row, "a", "下载图片", { href: media(d.output), download: d.format==="jpg"?"书摘.jpg":"书摘.png" });
    if (r.kind !== "excerpt") action("编辑", () => edit(r.kind, r));
    if (r.kind === "decor" && src && !r.archived)
      action("展示在相框", async () => {
        await save("decor", d, r);
        const room = type("room")[0],
          s = room?.data.r2;
        if (s?.stored?.includes("frame"))
          await save(
            "room",
            {
              ...room.data,
              r2: { ...s, stored: s.stored.filter((k) => k !== "frame") },
            },
            room,
          );
        panel.close();
      });
    if (d.audio || d.category === "track")
      action("打开唱片机", async () => {
        go("music");
        const song = find(r.parent) || r;
        if (song.data.media && song.data.audio !== false) await play(song);
      });
    else if (src && r.kind !== "decor")
      action("放入相框", async () => {
        await save(
          "decor",
          { title: d.title, media: src, x: 60, y: 28 },
          undefined,
          { parent: r.id },
        );
        panel.close();
      });
    if (r.kind !== "collection")
      action("收藏", async () => {
        await save(
          "collection",
          {
            title: d.title,
            text: d.text,
            media: src,
            category: d.output ? "quote" : src ? "photo" : "text",
            link: d.link,
            source: d.source,
          },
          undefined,
          { parent: r.id, book_id: r.book_id },
        );
        go("collection");
      });
    action(r.archived ? "取出" : "收起", async () => {
      await save(r.kind, d, r, { archived: !r.archived });
      back();
    });
    action("历史", () => history(r));
    if(r.kind==="excerpt")action("永久删除",async()=>{
      if(await eraseStudyImage("excerpt",r.id,r.version)){await window.refresh();back()}
    })
  }
  function source(r) {
    const s = r.data.source;
    openBook(
      "/reader/" +
        r.book_id +
        (s?.chapter_id
          ? "?engine=legacy&chapter_id=" +
            encodeURIComponent(s.chapter_id) +
            "&block=" +
            encodeURIComponent(s.start_block_id)
          : ""),
    );
  }
  async function history(r) {
    const root = dialog(editor, "历史版本");
    editor.dataset.kind = "history";
    let offset = 0;
    async function more() {
      const page = await api("study?history=" + r.id + "&offset=" + offset);
      for (const v of page.items) {
        const a = node(root, "revision");
        el(
          a,
          "small",
          date(v.created_at) +
            " · " +
            (v.editor === "user" ? "张先生" : "知夏") +
            " · " +
            v.version,
        );
        el(a, "h3", v.data.title);
        el(a, "p", v.data.text);
        if ((v.data.output || v.data.media) && !v.data.audio) pic(a, media(v.data.output || v.data.media));
        for (const b of v.data.blocks || [])
          el(a, "p", b.text || find(b.id)?.data.title || "引用");
        if (v.version !== r.version)
          btn(a, "恢复此版", async () => {
            await save(r.kind, v.data, r, { archived: v.archived });
            editor.close();
            go(r.kind);
          });
      }
      offset += page.items.length;
      if (page.more)
        btn(root, "更多", (e) => {
          e.target.remove();
          more();
        });
    }
    await more();
  }
  function tile(a, r) {
    const d = r.data,
      b = btn(a, "", () => detail(r), {
        className: "treasure",
        title: label(r),
      });
    if (d.audio || d.category === "track") pic(b, art("vinyl"));
    else if (d.output || d.media) pic(b, media(d.output || d.media));
    else el(b, "span", d.text || d.title || "未题名");
    el(b, "small", d.title || d.category || names[r.kind]);
  }
  pages.collection = (root) => {
    const bar = node(root, "lifeBar"),
      q = el(bar, "input", null, {
        placeholder: "搜索藏品与专题",
        type: "search",
      }),
      select = el(bar, "select", null, { ariaLabel: "藏品类别" });
    for (const [k, v] of Object.entries({
      全部: "",
      图像: "photo art",
      摘句: "quote",
      文字: "text",
      音乐: "track",
      纪念物: "object",
      收纳: "stored",
    }))
      select.add(new Option(k, v));
    btn(bar, "＋ 收藏", () => edit("collection"));
    btn(bar, "储藏室", () => go("decor"));
    const a = node(root, "cabinet");
    function display() {
      a.replaceChildren();
      for (const r of type("collection", true).sort(
        (a, b) => (a.data.rank || 0) - (b.data.rank || 0),
      )) {
        const d = r.data,
          k =
            d.category ||
            (d.audio
              ? "track"
              : d.source
                ? "quote"
                : d.media
                  ? "photo"
                  : "text");
        if (
          r.archived !== (select.value === "stored") ||
          !JSON.stringify(d).toLowerCase().includes(q.value.toLowerCase()) ||
          (select.value && !r.archived && !select.value.split(" ").includes(k))
        )
          continue;
        tile(a, r);
      }
      if (!a.childElementCount) el(a, "p", "这里还没有藏品。");
    }
    q.oninput = select.onchange = display;
    display();
  };
  pages.decor = (root) => {
    const bar = node(root, "lifeBar");
    btn(bar, "＋ 照片与故事", () => edit("decor"));
    btn(bar, "软木板", () => go("note"));
    const room = type("room", true)[0],
      s = room?.data.r2 || {},
      stored = new Set(s.stored || []);
    const a = node(root, "inventory");
    for (const [k, n] of Object.entries({
      tea: "茶杯",
      flowers: "花瓶",
      pillow: "抱枕",
      books: "书本",
      frame: "相框",
      plant: "绿植",
      bed: "空窝",
    })) {
      const off = k === "bed" ? !s.bed : stored.has(k);
      const b = btn(a, "", async () => {
        const box = dialog(editor, n);
        editor.dataset.kind = "item";
        pic(box, art(k));
        btn(box, off ? "放进小屋" : "收起", async () => {
          if (off) stored.delete(k);
          else stored.add(k);
          const r2 = {
            ...s,
            ...(k === "bed" ? { bed: off } : { stored: [...stored] }),
          };
          await save("room", { ...room?.data, r2 }, room);
          editor.close();
          go("decor");
        });
      });
      pic(b, art(k));
      el(b, "small", n + (off ? " · 收纳中" : ""));
    }
    for (const r of type("decor", true)) tile(a, r);
  };
  pages.note = (root) => {
    const bar = node(root, "lifeBar"),
      board = node(root, "cork"),
      tray = node(root, "lifeBar");
    const undo = [],
      rows = type("note"),
      nodes = new Map();
    let selected;
    const positions = rows.map((r, i) => ({
      ...{
        x: 21 + (i % 3) * 29,
        y: 27 + (Math.floor(i / 3) % 2) * 45,
        angle: 0,
      },
      ...r.data.board,
    }));
    function paint(i) {
      const b = nodes.get(i),
        p = positions[i];
      b.style.left = p.x + "%";
      b.style.top = p.y + "%";
      b.style.transform = "translate(-50%,-50%) rotate(" + p.angle + "deg)";
      b.classList.toggle("selected", i === selected);
    }
    function choose(i) {
      selected = i;
      nodes.forEach((_, j) => paint(j));
    }
    function change(i, p) {
      positions[i] = {
        x: Math.min(81, Math.max(19, p.x)),
        y: Math.min(76, Math.max(24, p.y)),
        angle: Math.min(20, Math.max(-20, p.angle)),
      };
      paint(i);
    }
    rows.forEach((r, i) => {
      const b = btn(board, "", () => choose(i), {
        className: "pinned",
        title: label(r),
      });
      nodes.set(i, b);
      paint(i);
      if (r.data.media) pic(b, media(r.data.media)).draggable = false;
      else el(b, "span", label(r));
      b.onkeydown = (e) => {
        if (!e.key.startsWith("Arrow")) return;
        e.preventDefault();
        choose(i);
        const p = positions[i];
        undo.push([i, p]);
        change(i, {
          ...p,
          x:
            p.x + (e.key === "ArrowLeft" ? -2 : e.key === "ArrowRight" ? 2 : 0),
          y: p.y + (e.key === "ArrowUp" ? -2 : e.key === "ArrowDown" ? 2 : 0),
        });
      };
      b.onpointerdown = (e) => {
        choose(i);
        b.setPointerCapture(e.pointerId);
        const old = positions[i],
          rect = board.getBoundingClientRect();
        let moved = false;
        b.onpointermove = (v) => {
          if (!moved) undo.push([i, old]);
          moved = true;
          change(i, {
            ...old,
            x: old.x + (100 * (v.clientX - e.clientX)) / rect.width,
            y: old.y + (100 * (v.clientY - e.clientY)) / rect.height,
          });
        };
        b.onlostpointercapture = () => (b.onpointermove = null);
      };
    });
    if (rows.length) choose(0);
    btn(bar, "查看 / 编辑", () => rows[selected] && detail(rows[selected]));
    btn(bar, "旋转", () => {
      const p = positions[selected];
      if (p) {
        undo.push([selected, p]);
        change(selected, { ...p, angle: p.angle >= 20 ? -20 : p.angle + 5 });
      }
    });
    btn(bar, "撤销", () => {
      const v = undo.pop();
      if (v) {
        positions[v[0]] = v[1];
        choose(v[0]);
      }
    });
    btn(bar, "完成", async (e) => {
      e.target.disabled = true;
      try {
        for (const i of new Set(undo.map((x) => x[0]))) {
          const r = rows[i];
          rows[i] = await save("note", { ...r.data, board: positions[i] }, r);
        }
        go("note");
      } finally {
        e.target.disabled = false;
      }
    });
    btn(tray, "＋ 便签或照片", () => edit("note"), { className: "deep" });
    for (const r of type("note", true))
      btn(tray, (r.archived ? "已收起 · " : "") + label(r).slice(0, 12), () =>
        detail(r),
      );
  };
  return {
    pages,
    show,
    detail,
    history,
    node,
    art,
    pic,
    find,
    label,
    date,
    source,
  };
})();

(() => {
  const { pages, node, date, art, pic, find, label, history } = life;
  const draftKey = "reading-letter-v2:";
  function compose(parent) {
    const key = draftKey + (parent || "new"),
      initial = JSON.parse(localStorage.getItem(key) || "null") || {
        id: crypto.randomUUID(),
        title: "",
        text: "",
        parent,
      };
    const a = dialog(editor, parent ? "回信" : "写给知夏");
    editor.dataset.kind = "write";
    const title = field(a, "标题", initial.title),
      body = field(a, "正文", initial.text, null, "area"),
      hint = el(a, "small", "草稿仅保存在本机");
    function cache() {
      Object.assign(initial, { title: title.value, text: body.value });
      localStorage.setItem(key, JSON.stringify(initial));
      hint.textContent = "已暂存到本机";
    }
    title.oninput = body.oninput = cache;
    btn(a, "舍弃草稿", () => {
      if (confirm("舍弃这份草稿？")) {
        localStorage.removeItem(key);
        editor.close();
        go("letter");
      }
    });
    btn(a, "寄出", async (e) => {
      const b = e.target;
      if (!body.value.trim()) {
        body.focus();
        return;
      }
      cache();
      b.disabled = title.disabled = body.disabled = true;
      try {
        await save(
          "letter",
          { title: title.value, text: body.value },
          {},
          { parent, id: initial.id },
        );
        localStorage.removeItem(key);
        editor.close();
        go("letter");
      } catch {
        hint.textContent = "尚未确认寄出，草稿已保留，可重试。";
      } finally {
        b.disabled = title.disabled = body.disabled = false;
      }
    });
  }
  function thread(r) {
    let a = r;
    const seen = new Set();
    while (a.parent && find(a.parent)?.kind === "letter" && !seen.has(a.id)) {
      seen.add(a.id);
      a = find(a.parent);
    }
    return a.id;
  }
  async function read(r) {
    const a = panel.querySelector("section");
    a.replaceChildren();
    panel.scrollTop = 0;
    btn(a, "‹　私人信箱", () => go("letter"));
    el(a, "h2", r.data.title || "一封信");
    el(
      a,
      "small",
      (r.author === "user" ? "写给知夏" : "来自知夏") +
        "　·　" +
        date(r.created_at),
    );
    const sheet = node(a, "stationery");
    el(sheet, "p", r.data.text);
    el(sheet, "div", r.author === "user" ? "张先生" : "知夏");
    btn(a, "回信", () => compose(r.id), { className: "deep" });
    const links = node(a, "lifeBar");
    for (const t of type("letter").filter(
      (x) => x.id !== r.id && thread(x) === thread(r),
    ))
      btn(
        links,
        date(t.created_at) + " · " + (t.data.title || "同一封来信"),
        () => read(t),
      );
    if (r.author === "xiaxia" && !r.data.read)
      await save("letter", r.data, r, { read: true });
  }
  pages.letter = (a) => {
    const bar = node(a, "lifeBar"),
      list = node(a, "post");
    function render(mode) {
      list.replaceChildren();
      if (mode === "draft") {
        for (const key of Object.keys(localStorage).filter((x) =>
          x.startsWith(draftKey),
        )) {
          const d = JSON.parse(localStorage.getItem(key));
          btn(list, d.title || "无题草稿", () => compose(d.parent));
        }
      } else
        for (const r of type("letter").filter((t) =>
          mode === "in" ? t.author === "xiaxia" : t.author === "user",
        )) {
          const b = btn(
            list,
            "",
            async () => {
              b.disabled = true;
              b.classList.add("opening");
              await new Promise((resolve) =>
                setTimeout(
                  resolve,
                  matchMedia("(prefers-reduced-motion: reduce)").matches
                    ? 0
                    : 180,
                ),
              );
              if (panel.open && b.isConnected) read(r);
            },
            { className: "envelope" },
          );
          el(b, "strong", new Date(r.created_at).getDate());
          pic(b, art("envelope"));
          const line = node(b, "summary");
          el(line, "b", r.data.title || "一封信");
          el(
            line,
            "small",
            date(r.created_at) +
              (r.data.read ? " · 已读" : " · 未读") +
              (r.parent ? " · 回信" : ""),
          );
        }
      if (!list.childElementCount)
        el(list, "p", mode === "draft" ? "还没有草稿" : "信箱里还没有信。");
    }
    for (const [key, title] of [
      ["in", "收信"],
      ["out", "寄出"],
      ["draft", "草稿"],
    ])
      btn(bar, title, () => render(key));
    btn(bar, "写信", () => compose(), { className: "deep" });
    render("in");
  };
  pages.journal = (a) => {
    const bar = node(a, "lifeBar"),
      month = el(bar, "input", null, { type: "month", ariaLabel: "月份" });
    btn(bar, "全部", () => {
      month.value = "";
      render();
    });
    btn(bar, "写手账", () => edit("journal"), { className: "deep" });
    btn(bar, "软木板", () => go("note"));
    const list = node(a, "journal");
    function block(box, d) {
      if (d.media || d.output) pic(box, media(d.output || d.media));
      if (d.text) el(box, "p", d.text);
    }
    const day = (r) =>
      r.data.date ||
      new Intl.DateTimeFormat("sv-SE").format(new Date(r.created_at));
    function render() {
      list.replaceChildren();
      for (const r of type("journal")
        .filter((r) => day(r).startsWith(month.value))
        .sort((a, b) => day(b).localeCompare(day(a)))) {
        const box = node(list, "ruled");
        el(
          box,
          "small",
          day(r) + "　 /　 " + (r.editor === "user" ? "张先生" : "知夏"),
        );
        el(box, "h3", r.data.title || "");
        block(box, r.data);
        for (const b of r.data.blocks || []) {
          if (!b.id) {
            block(box, b);
            continue;
          }
          const ref = find(b.id);
          if (!ref) {
            el(box, "small", "引用暂不可见");
            continue;
          }
          if (ref.kind === "music") {
            btn(
              box,
              (b.heard ? "听过 · " : "选曲 · ") + label(ref),
              () => {
                go("music");
                if (ref.data.media) play(ref);
              },
              { className: "songLine" },
            );
            continue;
          }
          if (ref.kind === "round") {
            btn(box, label(ref), () => go("round"));
            continue;
          }
          const link = btn(box, "", () => life.detail(ref), {
            className: "journalRef",
          });
          el(link, "strong", ref.data.title);
          block(link, ref.data);
        }
        if (r.book_id)
          btn(
            box,
            books.find((x) => x.id === r.book_id)?.title || "回到书中",
            () => life.source(r),
          );
        const row = node(box, "lifeBar");
        btn(row, "编辑", () => edit("journal", r));
        btn(row, "历史", () => history(r));
      }
      for (const p of progress) {
        const updated = p.current?.user?.updated_at || p.last_read;
        if (!updated) continue;
        const key = new Intl.DateTimeFormat("sv-SE").format(new Date(updated));
        if (key.startsWith(month.value))
          btn(
            list,
            key +
              "　最近读到 · " +
              (books.find((b) => b.id === p.id)?.title || "") +
              "　" +
              (p.user_chapter || ""),
            () => openBook("/reader/" + p.id),
          );
      }
      if (!list.childElementCount) el(list, "p", "本月还没有记录。");
    }
    month.onchange = render;
    render();
  };
})();

(() => {
  const { pages, node, pic, art, detail, label } = life;
  let sort = "new";
  pages.excerpt = (a) => {
    const bar = node(a, "lifeBar"),
      wall = node(a, "gallery");
    function layout() {
      const n = wall.clientWidth > 670 ? 3 : 2,
        heights = Array(n).fill(0);
      wall.replaceChildren();
      const columns = heights.map(() => node(wall, "column"));
      const rows = type("excerpt", true).filter(
        (r) => r.archived === (sort === "stored") && r.data.output,
      );
      if (sort === "title")
        rows.sort((x, y) => label(x).localeCompare(label(y), "zh"));
      if (!rows.length) {
        el(wall, "p", "从书页选中文字，制作第一张书摘。");
        return;
      }
      for (const r of rows) {
        const i = heights.indexOf(Math.min(...heights)),
          d = r.data;
        const b = btn(columns[i], "", () => detail(r), {
          className: "print",
          title: label(r),
        });
        const im = pic(b, media(d.output), label(r));
        im.loading = "lazy";
        const size = d.pixels || [1, 1.35];
        heights[i] += size[1] / size[0] + 0.06;
        if (d.pixels) im.style.aspectRatio = size.join("/");
      }
    }
    for (const [name, k] of [
      ["最近收藏", "new"],
      ["按书名", "title"],
      ["已收起", "stored"],
    ])
      btn(
        bar,
        name,
        () => {
          sort = k;
          go("excerpt");
        },
        { className: k === sort ? "active" : "" },
      );
    layout();
    const observer = new ResizeObserver(() => {
      if (!wall.isConnected) return observer.disconnect();
      if (
        wall.querySelector(".column") &&
        wall.children.length !== (wall.clientWidth > 670 ? 3 : 2)
      )
        layout();
    });
    observer.observe(wall);
  };
  const song = player.querySelector(".song"),
    sleeve = el(song, "img", null, { alt: "唱片封套" }),
    toggle = btn(player.lastElementChild, "播放", () => {
      if (!audio.src) {
        const r = type("music").find((x) => x.data.media);
        return r ? play(r) : message("请选择有音频的曲目");
      }
      if (audio.paused) audio.play();
      else audio.pause();
    });
  $("#next").before(toggle);
  function sync() {
    toggle.textContent = audio.paused ? "播放" : "暂停";
    const r = track || type("music").find((t) => t.data.media);
    const cover = books.find((b) => b.id === r?.book_id)?.cover_url;
    sleeve.src = r?.data.cover ? media(r.data.cover) : cover || art("rain");
    song.querySelector("strong").textContent = r?.data.title || "选择唱片";
    for (const b of panel.querySelectorAll("[data-song]"))
      b.classList.toggle("active", b.dataset.song === track?.id);
  }
  for (const name of ["playing", "pause", "loadedmetadata", "error"])
    audio.addEventListener(name, sync);
  pages.music = (a) => {
    const bar = node(a, "lifeBar"),
      list = node(a, "playlist"),
      groups = el(bar, "select", null, { ariaLabel: "歌单" });
    groups.add(new Option("所有歌单", ""));
    for (const t of new Set(
      type("music")
        .map((t) => t.data.tags)
        .filter(Boolean),
    ))
      groups.add(new Option(t, t));
    const book = frame.hidden
      ? null
      : books.find((b) => frame.src.includes(b.id));
    if (book) groups.add(new Option("本书 · " + book.title, "@book"));
    btn(bar, "＋ 添加", () => edit("music", undefined, book?.id));
    el(bar, "a", "打开 Spotify ↗", {
      href: "https://open.spotify.com/",
      target: "_blank",
      rel: "noopener noreferrer",
    });
    function render() {
      list.replaceChildren();
      for (const r of type("music").filter(
        (r) =>
          !groups.value ||
          (groups.value === "@book"
            ? r.book_id === book.id
            : r.data.tags === groups.value),
      )) {
        const row = node(list, "lifeBar");
        if (r.data.media) btn(row, label(r), () => play(r)).dataset.song = r.id;
        else el(row, "span", label(r));
        if (/^https:\/\//.test(r.data.link))
          el(row, "a", "外部播放 ↗", {
            href: r.data.link,
            rel: "noopener noreferrer",
            target: "_blank",
          });
        el(
          row,
          "small",
          [r.data.tags, books.find((b) => b.id === r.book_id)?.title]
            .filter(Boolean)
            .join(" · "),
        );
        btn(row, "编辑", () => edit("music", r));
        btn(row, "收藏", async () => {
          await save(
            "collection",
            {
              title: r.data.title,
              category: "track",
              audio: true,
              media: r.data.media,
              link: r.data.link,
            },
            undefined,
            { parent: r.id, book_id: r.book_id },
          );
          go("collection");
        });
      }
      sync();
    }
    groups.onchange = render;
    render();
  };
})();

(() => {
  const { node, date, pic } = life;
  let bookId,
    who = "user";
  life.pages.round = async (a) => {
    const bar = node(a, "lifeBar"),
      select = el(bar, "select", null, { ariaLabel: "选择书籍" });
    for (const b of books) select.add(new Option(b.title, b.id));
    if (!books.some((b) => b.id === bookId))
      bookId = type("round")[0]?.book_id || books[0]?.id;
    if (!bookId) {
      el(a, "p", "书架上还没有书。");
      return;
    }
    select.value = bookId;
    select.onchange = () => {
      bookId = select.value;
      go("round");
    };
    for (const [k, n] of [
      ["user", "张先生"],
      ["xiaxia", "林知夏"],
    ])
      btn(
        bar,
        n,
        () => {
          who = k;
          go("round");
        },
        { className: k === who ? "active" : "" },
      );
    const book = books.find((b) => b.id === bookId),
      first = progress.find((b) => b.id === bookId);
    const list = node(a, "timeline");
    const data = await api("study/history/" + bookId);
    if (!list.isConnected) return;
    const groups = new Map();
    for (const r of data.rounds) {
      if (r.author !== who && !r.shared) continue;
      if (!groups.has(r.id) || r.owner === who) groups.set(r.id, r);
    }
    function row(r, n) {
      const box = node(list, "roundLine"),
        number = el(box, "strong", String(n).padStart(2, "0")),
        body = node(box, "roundBody");
      const own = r?.owner === who,
        finished = r ? own && r.finished_at : first?.[who + "_completed_at"];
      el(
        body,
        "b",
        (n === 1 ? "初读" : "第 " + n + " 遍") +
          "　·　" +
          (finished
            ? "已读"
            : r && r.archived
              ? "已收起"
              : r && !own
                ? "尚未开始"
                : "阅读记录"),
      );
      const info = [
        r ? date(r.started) : "初读",
        finished ? date(finished) + " 读完" : "",
        r && own ? r.chapters + " 章已确认" : "",
        r ? r.traces + " 条笔迹" : "",
      ].filter(Boolean);
      el(body, "small", info.join("　"));
      const actions = node(body, "lifeBar");
      if (!r) {
        btn(actions, "封底与时间线", () =>
          openBook("/reader/" + bookId + "/after-reading"),
        );
        btn(actions, "回到初读", () => openBook("/reader/" + bookId));
      } else if (!r.archived && (r.author === "user" || r.shared)) {
        btn(actions, "本轮封底", async () => {
          const result = await api("study/round", {
            book_id: bookId,
            round_id: r.id,
          });
          const root = dialog(editor, book.title);
          editor.dataset.kind = "finish";
          const cover = node(root, "finale");
          if (book.cover_url) pic(cover, book.cover_url);
          el(
            cover,
            "h3",
            result.shared_completed
              ? "共同读完"
              : finished
                ? "读到了最后一页"
                : "本轮记录",
          );
          for (const s of result.states) {
            el(
              root,
              "p",
              (s.owner === "user" ? "张先生" : "知夏") +
                " · " +
                s.completed.length +
                " 章" +
                (s.finished_at ? " · " + date(s.finished_at) : ""),
            );
            if (s.reflection) el(root, "p", s.rating + " / 5　" + s.reflection);
            if (s.letter) el(root, "p", s.letter);
          }
          const user = result.states.find((s) => s.owner === "user");
          const mode = result.revealed ? "letter" : "reflection";
          if (user?.finished_at && (!result.revealed || !user.letter)) {
            const note = field(
              root,
              mode === "letter" ? "封底信" : "封底寄语",
              user[mode] || "",
              null,
              "area",
            );
            const rating =
              mode === "reflection"
                ? field(root, "评分", user.rating || 5, [
                    "1",
                    "2",
                    "3",
                    "4",
                    "5",
                  ])
                : null;
            btn(root, "保存", async () => {
              if (!note.value.trim()) return;
              await api("study/round", {
                book_id: bookId,
                round_id: r.id,
                [mode]: note.value,
                rating: rating?.value,
              });
              editor.close();
              go("round");
            });
          }
        });
        btn(actions, finished ? "回看本轮" : "继续阅读", () =>
          openBook("/reader/" + bookId + "?round=" + r.id),
        );
      }
    }
    let n = groups.size + 1;
    for (const r of groups.values()) row(r, n--);
    row(null, 1);
    btn(a, "开启新一轮阅读", () => edit("round", undefined, bookId), {
      className: "deep",
    });
  };
})();
