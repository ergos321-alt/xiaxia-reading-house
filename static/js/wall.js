"use strict";
window.mountWall = function ({
  api,
  openBookEditor,
  deleteBook,
  buildTextIndex,
  study,
  fileInput,
  uploadStatus,
}) {
  const $ = (id) => document.getElementById(id),
    shelf = $("bookshelf"),
    sheet = $("arrange"),
    tabs = $("shelves");
  const names = {
    shared: "共同书架",
    user: "我的书架",
    xiaxia: "知夏的书架",
    wish: "愿望单",
    all: "全部藏书",
  };
  const stateKey = location.search.includes("review=1")
    ? "wall-review"
    : "wall-state";
  const initial = {
    scope: "shared",
    query: "",
    status: "",
    order: "自定义",
    flat: false,
  };
  let state = {
      ...initial,
      ...JSON.parse(sessionStorage.getItem(stateKey) || "{}"),
    },
    books = [],
    wishes = [],
    groups = [],
    rounds = [],
    notes = [],
    meta = new Map(),
    pair = new Map(),
    cols = 0,
    loaded = false,
    task = 0,
    upload = null;
  const scroll = new Map(),
    asset = "/study/shelf/",
    uuid = () => crypto.randomUUID();
  function node(tag, root, text, cls) {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (cls) n.className = cls;
    root.append(n);
    return n;
  }
  function action(root, label, fn, cls) {
    const b = node("button", root, label, cls);
    b.type = "button";
    b.onclick = async (e) => {
      if (b.dataset.busy) return;
      b.dataset.busy = "1";
      try {
        await fn(e);
      } catch (err) {
        report(err);
      } finally {
        delete b.dataset.busy;
      }
    };
    return b;
  }
  function report(err) {
    const msg =
      err.data?.error === "version_conflict"
        ? "书架已有更新，请刷新后核对。"
        : err.message;
    if (sheet.open) {
      $("notice").textContent = msg;
      sheet.scrollTop = 0;
    } else {
      uploadStatus.textContent = msg;
      uploadStatus.classList.add("error");
    }
    if (err.data?.error === "version_conflict")
      action(sheet.open ? $("notice") : uploadStatus, "重新读取", () => {
        sheet.close();
        return reload();
      });
  }
  function dialog(title) {
    sheet.replaceChildren();
    const head = node("div", sheet, null, "heading");
    node("h2", head, title).id = "heading";
    action(head, "", () => sheet.close(), "close").ariaLabel = "关闭";
    node("div", sheet, null, "notice").id = "notice";
    $("notice").role = "alert";
    const body = node("div", sheet, null, "options");
    if (!sheet.open) sheet.showModal();
    sheet.scrollTop = 0;
    return body;
  }
  sheet.addEventListener("click", (e) => {
    const r = sheet.getBoundingClientRect();
    if (
      e.target === sheet &&
      (e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom)
    )
      sheet.close();
  });
  function field(root, name, value = "", type = "text") {
    const label = node("label", root, name),
      el = node(type === "area" ? "textarea" : "input", label);
    if (type !== "area") el.type = type;
    if (type === "checkbox") el.checked = value;
    else el.value = value ?? "";
    el.ariaLabel = name;
    return el;
  }
  function select(root, name, options, value) {
    const el = node("select", node("label", root, name));
    for (const [key, title] of options) el.add(new Option(title, key));
    el.value = value;
    return el;
  }
  const info = (b) => meta.get(b.id)?.data || {},
    shelves = (b) => info(b).shelves || ["shared"],
    custom = (b) => info(b).groups || [];
  const progress = (b) => pair.get(b.id)?.current || {};
  const stat = (b, s = state.scope) => {
    const cp = progress(b)[s === "xiaxia" ? "xiaxia" : "user"];
    return (
      info(b).status ||
      (cp?.finished
        ? "已读"
        : cp?.fraction != null || (cp?.updated_at && cp?.chapter)
          ? "在读"
          : "想读")
    );
  };
  const title = (id) =>
    names[id] || groups.find((g) => g.id === id)?.data.title;
  const reader = (b, key = progress(b).user?.round_id) =>
    "/reader/" +
    encodeURIComponent(b.id) +
    (key ? "?round=" + encodeURIComponent(key) : "");
  const available = () => [
    ["shared", "共同"],
    ["user", "我的"],
    ["xiaxia", "知夏"],
    ...groups.map((g) => [g.id, g.data.title]),
    ["wish", "愿望单"],
  ];
  const progressText = (v) =>
    Number.isFinite(v) ? Math.round(100 * v) + "%" : "—";
  function listing(s) {
    let rows =
      s.scope === "wish"
        ? wishes.map((w) => ({
            id: w.id,
            ...(books.find((b) => b.id === w.book_id) || {}),
            wish: w,
            title: w.data.title,
            author: w.data.author || "",
            reason: w.data.text,
          }))
        : books.filter(
            (b) =>
              s.scope === "all" ||
              shelves(b).includes(s.scope) ||
              custom(b).includes(s.scope),
          );
    const q = s.query.trim().toLocaleLowerCase();
    rows = rows.filter(
      (b) =>
        (!s.status ||
          (b.wish && !b.wish.book_id ? "想读" : stat(b, s.scope)) ===
            s.status) &&
        [b.title, b.author, b.reason, info(b).tags, ...custom(b).map(title)]
          .join(" ")
          .toLocaleLowerCase()
          .includes(q),
    );
    const by = s.order;
    return rows.sort((a, b) => {
      if (by === "书名" || by === "作者") {
        const k = by === "书名" ? "title" : "author";
        return (a[k] || "").localeCompare(b[k] || "", "zh-CN");
      }
      if (by === "最近阅读") {
        const owner = s.scope === "xiaxia" ? "xiaxia" : "user";
        return (progress(b)[owner]?.updated_at || "").localeCompare(
          progress(a)[owner]?.updated_at || "",
        );
      }
      return (info(a).rank || 0) - (info(b).rank || 0);
    });
  }
  async function records(kind) {
    let items = [],
      page;
    do {
      page = await api(
        "/api/study?limit=100&kind=" + kind + "&offset=" + items.length,
      );
      items.push(...page.items);
    } while (page.more);
    return items;
  }
  async function reload() {
    const seq = ++task;
    shelf.setAttribute("aria-busy", "true");
    try {
      const [list, props, positions, customs, requests, memos, history] =
        await Promise.all([
          api("/api/books"),
          records("shelf"),
          api("/api/study/progress"),
          records("shelf_group"),
          records("wish"),
          records("note"),
          records("round"),
        ]);
      if (seq !== task) return;
      books = list.books;
      meta = new Map(props.map((r) => [r.book_id, r]));
      pair = new Map(positions.books.map((r) => [r.id, r]));
      groups = customs.filter((g) => !g.archived);
      wishes = requests.filter((w) => !w.archived);
      rounds = history.filter(
        (r) => !r.archived && (r.author === "user" || r.data.shared === true),
      );
      notes = memos.filter(
        (n) =>
          !n.archived &&
          !(
            n.author === "xiaxia" &&
            JSON.parse(localStorage.getItem("study-paper") || "{}").spoilers ===
              "开启"
          ),
      );
      if (!title(state.scope)) state.scope = "shared";
      loaded = true;
      render();
      if (uploadStatus.classList.contains("retry"))
        uploadStatus.replaceChildren();
    } catch (e) {
      uploadStatus.className = "retry";
      uploadStatus.textContent =
        (loaded ? "暂时显示上次读取的书架。" : "书架载入失败。") + e.message;
      action(uploadStatus, "重试", reload);
      node("a", uploadStatus, "原版书架").href = "?view=classic";
    } finally {
      if (seq === task) shelf.removeAttribute("aria-busy");
    }
  }
  function columns() {
    const w = document.documentElement.clientWidth;
    return w < 350
      ? 2
      : w < 600
        ? 3
        : w < 900
          ? 4
          : w < 1200 && innerHeight > w
            ? 4
            : 6;
  }
  function switchTo(id, changes = {}) {
    scroll.set(state.scope, scrollY);
    state = { ...state, scope: id, query: "", status: "", ...changes };
    sheet.close();
    render();
    scrollTo(0, changes.query || changes.status ? 0 : scroll.get(id) || 0);
  }
  function render() {
    sessionStorage.setItem(stateKey, JSON.stringify(state));
    document.body.classList.toggle("flat", state.flat);
    $("scope").textContent = title(state.scope);
    $("grid").textContent = state.flat ? "层板" : "网格";
    $("search").classList.toggle("chosen", !!state.query);
    $("filters").classList.toggle(
      "chosen",
      !!state.status || state.order !== "自定义",
    );
    tabs.replaceChildren();
    for (const [id, label] of available()) {
      const b = action(tabs, label, () =>
        id === state.scope ? manage() : switchTo(id),
      );
      if (id === state.scope) b.setAttribute("aria-current", "page");
    }
    if (state.scope === "all")
      action(tabs, "全部", manage).setAttribute("aria-current", "page");
    const chosen = tabs.querySelector("[aria-current]");
    if (chosen)
      tabs.scrollLeft = Math.max(
        0,
        chosen.offsetLeft + chosen.offsetWidth - tabs.clientWidth + 20,
      );
    shelf.replaceChildren();
    cols = columns();
    shelf.style.setProperty("--cols", cols);
    const list = listing(state);
    if (state.query || state.status) {
      const banner = node("div", shelf, null, "summary");
      node(
        "span",
        banner,
        [state.query, state.status, list.length + " 本"]
          .filter(Boolean)
          .join(" · "),
      );
      action(banner, "清除", () => switchTo(state.scope));
    }
    let row;
    for (let i = 0; i <= list.length; i++) {
      if (i % cols === 0) row = node("section", shelf, null, "tier");
      if (i === list.length) {
        const slot = node("div", row, null, "slot");
        action(slot, "添加", addMenu, "add").ariaLabel = "添加一本书";
      } else card(row, list[i], i);
    }
  }
  function card(row, b, index) {
    const article = node("article", row, null, "book-card");
    article.dataset.bookId = b.id;
    const slot = node("div", article, null, "slot");
    const button = b.wish
      ? action(slot, "", () => wishMenu(b), "book-title book-cover")
      : node("a", slot, null, "book-title book-cover");
    if (!b.wish) button.href = reader(b);
    button.draggable = false;
    button.ariaLabel = b.title + " · " + (b.author || "未知作者");
    button.title = button.ariaLabel;
    function placeholder() {
      button.replaceChildren();
      button.classList.add("missing");
      node("strong", button, b.title);
      node("small", button, b.author || (b.wish ? "愿望单" : "暂无封面"));
    }
    if (b.cover_url) {
      const img = node("img", button);
      img.alt = b.title + "封面";
      img.decoding = "async";
      img.loading = index < cols * 2 ? "eager" : "lazy";
      img.onload = () => {
        button.style.setProperty(
          "--ratio",
          img.naturalWidth / img.naturalHeight,
        );
        button.classList.add("ready");
      };
      img.onerror = () => {
        placeholder();
        button.title += " · 原生封面读取失败";
      };
      img.src = b.cover_url;
    } else placeholder();
    const show = () => (b.wish ? wishMenu(b) : bookMenu(b));
    let timer,
      x,
      y,
      held = false;
    const cancel = () => clearTimeout(timer);
    button.onpointerdown = (e) => {
      cancel();
      held = false;
      if (e.button !== 0) return;
      x = e.clientX;
      y = e.clientY;
      timer = setTimeout(() => {
        held = true;
        show();
      }, 460);
    };
    button.onpointermove = (e) => {
      if (Math.hypot(e.clientX - x, e.clientY - y) > 9) cancel();
    };
    button.onpointerup =
      button.onpointerleave =
      button.onpointercancel =
        cancel;
    button.oncontextmenu = (e) => {
      e.preventDefault();
      cancel();
      if (!held) show();
    };
    button.addEventListener(
      "click",
      (e) => {
        if (held) {
          e.preventDefault();
          e.stopImmediatePropagation();
          held = false;
        }
      },
      true,
    );
    const more = action(slot, "", show, "more");
    more.ariaLabel = "管理《" + b.title + "》";
    more.title = "管理书籍";
    if (!b.wish) {
      const noteCount = notes.filter((n) => n.book_id === b.id).length;
      if (noteCount)
        action(slot, "", () => memo(b), "clip").ariaLabel =
          noteCount + " 条便签";
      if (b.text_index_status && b.text_index_status !== "ready") {
        const status = b.text_index_status;
        action(
          slot,
          status === "failed"
            ? "索引失败"
            : status === "processing"
              ? "整理中"
              : "待索引",
          () => bookMenu(b),
          "index-state",
        );
      }
    }
    const pairButton = action(
      article,
      "",
      () => (b.wish ? wishMenu(b) : historyFor(b)),
      "pair",
    );
    const descriptions = [];
    for (const [id, name, icon] of [
      ["xiaxia", "林知夏", "cat"],
      ["user", "张先生", "pup"],
    ]) {
      const p = progress(b)[id],
        f = p?.fraction;
      const line = node("span", pairButton, null, icon);
      const im = node("img", line);
      im.src = asset + icon + ".webp";
      im.alt = "";
      node("i", node("span", line, null, "bar")).style.width =
        (Number.isFinite(f) ? 100 * f : 0) + "%";
      node("span", line, progressText(f));
      const label =
        name + " " + (Number.isFinite(f) ? progressText(f) : "位置未知");
      line.ariaLabel = label;
      line.dataset.owner = id;
      line.dataset.round = p?.round_id || "";
      descriptions.push(label);
    }
    pairButton.ariaLabel = b.title + "，" + descriptions.join("，");
    pairButton.title = "查看历次共读";
  }
  async function save(kind, data, old, extra = {}) {
    const body = {
      id: uuid(),
      ...old,
      kind,
      data: { ...old?.data, ...data },
      ...extra,
    };
    return (
      await api("/api/study", { method: "POST", body: JSON.stringify(body) })
    ).item;
  }
  async function finish(id) {
    sheet.close();
    await reload();
    if (id) switchTo(id);
  }
  function saveBook(b, delta) {
    const old = meta.get(b.id);
    return save(
      "shelf",
      { shelves: shelves(b), groups: custom(b), ...delta },
      old,
      { book_id: b.id, archived: false },
    );
  }
  function attach(b, scope = state.scope) {
    if (
      scope === "all" ||
      scope === "wish" ||
      shelves(b).includes(scope) ||
      custom(b).includes(scope)
    )
      return;
    return saveBook(
      b,
      names[scope]
        ? { shelves: [...shelves(b), scope] }
        : { groups: [...custom(b), scope] },
    );
  }
  async function remove(b) {
    if (
      !confirm(
        "从「" +
          title(state.scope) +
          "」移出《" +
          b.title +
          "》？原书、进度和其他书架归属均保留，可在全部藏书中找回。",
      )
    )
      return;
    await saveBook(b, {
      shelves: shelves(b).filter((g) => g !== state.scope),
      groups: custom(b).filter((g) => g !== state.scope),
    });
    await finish();
  }
  function historyFor(b) {
    const root = dialog("历次共读"),
      p = pair.get(b.id);
    node("h3", root, b.title);
    action(root, "管理本书", () => bookMenu(b));
    const basis = {
      publication: "出版物定位",
      block: "原文位置",
      chapter: "章节起点",
      chunk: "阅读片段位置",
    };
    for (const [owner, name] of [
      ["xiaxia", "林知夏"],
      ["user", "张先生"],
    ]) {
      const cp = progress(b)[owner];
      const entry = node("div", root, null, "detail");
      node("strong", entry, name + "　" + progressText(cp?.fraction));
      const round = cp?.round_id
        ? rounds.find((r) => r.id === cp.round_id)?.data.title || "重读"
        : "初读";
      node(
        "p",
        entry,
        [
          round,
          cp?.updated_at ? cp?.chapter : null,
          basis[cp?.basis] || "暂无可定位的进度",
          cp?.finished ? "已确认完读" : "",
        ]
          .filter(Boolean)
          .join(" · "),
      );
      if (owner === "xiaxia" && !cp?.round_id && p?.ai_coverage != null)
        node(
          "small",
          entry,
          "已完成章节的正文覆盖率 " + progressText(p.ai_coverage / 100),
        );
    }
    node("small", root, "百分比表示当前位置。完读按独立的章节完成记录确认。");
    node("a", root, "打开初读").href = reader(b, null);
    for (const r of rounds.filter((r) => r.book_id === b.id))
      node("a", root, "打开重读 · " + (r.data.title || r.created_at)).href =
        reader(b, r.id);
    action(root, "发起重读", () => {
      sheet.close();
      study("round/" + b.id);
    });
  }
  function bookMenu(b) {
    const root = dialog(b.title);
    node(
      "a",
      root,
      "继续阅读　·　" + progressText(progress(b).user?.fraction),
    ).href = reader(b);
    action(root, "移动到其他书架", () => arrange(b));
    action(root, "查看历次共读", () => historyFor(b));
    if (state.scope !== "all")
      action(root, "从本架移除", () => remove(b), "accent");
    action(root, "更多管理", () => advanced(b));
  }
  function advanced(b) {
    const root = dialog(b.title);
    node("p", root, b.author || "未知作者");
    action(root, "归属、分组与排序", () => arrange(b));
    action(root, "邀请与便签", () => memo(b));
    action(root, "编辑书名和作者", () => {
      sheet.close();
      openBookEditor(b);
    });
    action(root, "加入愿望单", () => wishEditor(null, b));
    if (b.format === "epub" && b.text_index_status !== "ready") {
      const labels = {
        failed: "索引失败 · 重新整理",
        pending: "建立正文索引",
        processing: "整理中",
      };
      const btn = action(
        root,
        labels[b.text_index_status] || "整理正文",
        () => {
          if (confirm("确认整理《" + b.title + "》的正文索引？")) {
            sheet.close();
            return buildTextIndex(b, btn);
          }
        },
      );
      btn.disabled = b.text_index_status === "processing";
    }
    action(
      root,
      "永久删除原书",
      () => {
        sheet.close();
        return deleteBook(b);
      },
      "danger",
    );
  }
  function memo(b) {
    const root = dialog("邀请与便签");
    for (const n of notes.filter((r) => r.book_id === b.id))
      node(
        "p",
        root,
        (n.author === "user" ? "张先生" : "知夏") +
          "　" +
          (n.data.text || n.data.title),
      );
    const text = field(root, "留言", "", "area"),
      id = uuid();
    async function submit(invite) {
      if (!text.value.trim() && !invite) throw Error("请写下便签内容");
      await save(
        "note",
        {
          title: (invite ? "共读邀请 · " : "便签 · ") + b.title,
          text: text.value.trim() || "一起读《" + b.title + "》吧",
          invite,
        },
        { id },
        { book_id: b.id },
      );
      await finish();
    }
    action(root, "夹上便签", () => submit(false));
    action(root, "发出共读邀请", () => submit(true), "accent");
  }
  function arrange(b) {
    const root = dialog("书架与分组"),
      d = info(b);
    node("p", root, b.title);
    const boxes = available()
      .filter(([key]) => key !== "wish")
      .map(([key, label]) => [
        key,
        field(
          root,
          key === "user" ? "张先生" : label,
          [...shelves(b), ...custom(b)].includes(key),
          "checkbox",
        ),
      ]);
    const tags = field(root, "专题标签", d.tags),
      rank = field(root, "架上顺序", d.rank || 0, "number");
    const status = select(
      root,
      "阅读状态",
      ["", "想读", "在读", "已读", "搁置"].map((s) => [s, s || "随阅读记录"]),
      d.status || "",
    );
    action(
      root,
      "保存归属",
      async () => {
        const ids = boxes.filter(([, n]) => n.checked).map(([k]) => k);
        if (!ids.length && !confirm("移出所有书架？可从全部藏书找回。")) return;
        await saveBook(b, {
          shelves: ids.filter((k) => names[k]),
          groups: ids.filter((k) => !names[k]),
          tags: tags.value,
          rank: +rank.value,
          status: status.value,
        });
        await finish();
      },
      "accent",
    );
    action(root, "新建书架", () => groupEditor(null, b));
  }
  function groupEditor(g, b) {
    const root = dialog(g ? "管理书架" : "新建书架"),
      name = field(root, "名称", g?.data.title),
      id = g?.id || uuid();
    action(
      root,
      "保存书架",
      async () => {
        const t = name.value.trim();
        if (
          !t ||
          available().some(
            ([key, display]) =>
              key !== id && (display === t || title(key) === t),
          ) ||
          t === "全部藏书"
        )
          throw Error("请填写不重复的书架名");
        await save("shelf_group", { title: t }, g || { id });
        if (b) await attach(b, id);
        await finish(id);
      },
      "accent",
    );
    if (g)
      action(root, "收起书架", async () => {
        if (confirm("收起这座书架？原书与归属会保留。")) {
          await save(g.kind, {}, g, { archived: true });
          await finish("shared");
        }
      });
    name.focus();
  }
  function manage() {
    const root = dialog("切换书架");
    for (const [id] of [...available(), ["all"]])
      action(root, title(id), () => switchTo(id));
    const g = groups.find((g) => g.id === state.scope);
    if (g) action(root, "管理当前书架", () => groupEditor(g), "accent");
    action(root, "新建书架", () => groupEditor());
    action(root, "恢复收起的书架", async () => {
      const list = (await records("shelf_group")).filter((r) => r.archived),
        box = dialog("收起的书架");
      if (!list.length) node("p", box, "没有收起的书架");
      for (const r of list)
        action(box, "恢复 · " + r.data.title, async () => {
          await save(r.kind, {}, r, { archived: false });
          await finish(r.id);
        });
    });
    node("a", root, "批注管理").href = "/annotations/manage";
    node("a", root, "原版书架").href = "/library?view=classic";
    const form = node("form", root);
    form.action = "/logout";
    form.method = "post";
    form.target = "_top";
    node("button", form, "离开小屋");
  }
  function wishEditor(w, b) {
    const root = dialog(w ? "编辑愿望" : "加入愿望单"),
      d = w?.data || {},
      name = field(root, "书名", d.title || b?.title),
      author = field(root, "作者", d.author || b?.author),
      reason = field(root, "理由", d.text, "area");
    const id = w?.id || uuid();
    action(
      root,
      "保存愿望",
      async () => {
        if (!name.value.trim()) throw Error("请填写书名");
        await save(
          "wish",
          {
            title: name.value.trim(),
            author: author.value.trim(),
            text: reason.value.trim(),
          },
          w || { id },
          b ? { book_id: b.id } : {},
        );
        await finish("wish");
      },
      "accent",
    );
    name.focus();
  }
  function wishMenu(b) {
    const root = dialog(b.title),
      w = b.wish;
    if (b.author || b.reason)
      node("p", root, [b.author, b.reason].filter(Boolean).join(" · "));
    if (w.book_id) node("a", root, "打开关联书籍").href = reader(b);
    else {
      action(root, "关联已有藏书", () => chooseBook(w));
      action(root, "上传并关联", () => pickFile(w));
    }
    action(root, "编辑愿望", () => wishEditor(w));
    action(root, "从愿望单移除", async () => {
      if (confirm("移除此愿望？不会删除原书。")) {
        await save("wish", {}, w, { archived: true });
        await finish();
      }
    });
  }
  function chooseBook(w) {
    const root = dialog(w ? "关联已有藏书" : "从已有书架选取");
    const search = field(root, "搜索", "", "search"),
      list = node("div", root, null, "options");
    function filter() {
      list.replaceChildren();
      for (const b of books.filter((b) =>
        (b.title + " " + b.author)
          .toLowerCase()
          .includes(search.value.trim().toLowerCase()),
      )) {
        const exists =
          !w &&
          state.scope !== "wish" &&
          (shelves(b).includes(state.scope) || custom(b).includes(state.scope));
        const btn = action(
          list,
          b.title + (exists ? " · 已在架上" : ""),
          async () => {
            if (w) await save("wish", {}, w, { book_id: b.id });
            else if (state.scope === "wish") return wishEditor(null, b);
            else await attach(b);
            await finish(state.scope);
          },
        );
        btn.disabled = exists;
      }
      if (!list.childElementCount) node("p", list, "没有匹配的藏书");
    }
    filter();
    search.oninput = filter;
  }
  function pickFile(w) {
    upload = { scope: state.scope, w };
    sheet.close();
    fileInput.click();
  }
  function addMenu() {
    if (state.scope === "wish") return wishEditor();
    const root = dialog("添加一本书");
    action(root, "从设备选择 EPUB 或 TXT", () => pickFile());
    if (state.scope !== "all")
      action(root, "从已有书架选取", () => chooseBook());
    action(root, "加入愿望单", () => wishEditor());
    action(root, "新建书架", () => groupEditor(), "accent");
  }
  async function added(b) {
    const target = upload || { scope: state.scope };
    if (target.w) await save("wish", {}, target.w, { book_id: b.id });
    else await attach(b, target.scope);
    switchTo(target.scope);
    upload = null;
  }
  async function existing(id) {
    const b = books.find((b) => b.id === id);
    if (b && confirm("书库中已有《" + b.title + "》，使用现存书籍？")) {
      try {
        await added(b);
        await reload();
        uploadStatus.textContent = "已使用原书，未重复上传。";
      } catch (e) {
        report(e);
      }
    }
  }
  function filters(focus) {
    const root = dialog("搜索与筛选");
    root.append($("filter-fields").content.cloneNode(true));
    const q = $("find"),
      range = $("range"),
      status = $("status"),
      order = $("order");
    for (const [k] of [...available(), ["all"]])
      range.add(new Option(title(k), k));
    q.value = state.query;
    range.value = state.scope;
    status.value = state.status;
    order.value = state.order;
    const next = () => ({
      scope: range.value,
      query: q.value,
      status: status.value,
      order: order.value,
    });
    const apply = action(
      root,
      "",
      () => switchTo(range.value, next()),
      "accent",
    );
    const update = () =>
      (apply.textContent = "查看 " + listing(next()).length + " 本书");
    root.oninput = update;
    root.onchange = update;
    update();
    action(root, "清除筛选", () => switchTo(state.scope, { order: "自定义" }));
    q.onkeydown = (e) => {
      if (e.key === "Enter") apply.click();
    };
    if (focus) q.focus();
  }
  $("scope").onclick = manage;
  $("search").onclick = () => filters(true);
  $("filters").onclick = () => filters(false);
  $("grid").onclick = () => {
    state.flat = !state.flat;
    render();
  };
  window.addEventListener("resize", () => {
    if (loaded && cols !== columns()) render();
  });
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) reload();
  });
  return { reload, added, existing };
};
