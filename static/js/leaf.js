const THEMES = {
  ivory: {
    paper: "#f8f3e8",
    body: "#37332d",
    title: "#32291f",
    note: "#73695c",
    selection: "#e7d4a9",
    xia: "#99493f",
    zhang: "#326457",
  },
  moss: {
    paper: "#e6ede1",
    body: "#283b32",
    title: "#203c31",
    note: "#526553",
    selection: "#c1d7bb",
    xia: "#934642",
    zhang: "#275d58",
  },
  rose: {
    paper: "#f5e6e3",
    body: "#402e32",
    title: "#48252f",
    note: "#76565e",
    selection: "#e3c3bd",
    xia: "#923d4d",
    zhang: "#305e61",
  },
  night: {
    paper: "#192630",
    body: "#dce1de",
    title: "#f6ead6",
    note: "#aab8bf",
    selection: "#455568",
    xia: "#f0a69a",
    zhang: "#93ccc3",
  },
};
(() => {
  const ranges = new WeakMap();
  const $ = (s) => document.querySelector(s),
    body = document.body,
    side = $("#marginalia"),
    content = $("#chapter-content"),
    panel = $("#annotation-dialog"),
    form = $("#annotation-view-form");
  let d,
    palette,
    get = () => [],
    adapter,
    renderer,
    size = 19,
    frame,
    expanded,
    list = false,
    rail = 0,
    visible = [],
    version = 0;
  const make = (root, tag, text, cl) => {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (cl) el.className = cl;
    root.append(el);
    return el;
  };
  function button(root, label, run) {
    const b = make(root, "button", label);
    b.type = "button";
    b.onclick = run;
    return b;
  }
  function configure(settings, p) {
    d = settings;
    palette = p;
    const names = Object.keys(p);
    Object.values(THEMES).forEach((t, i) => (p[names[i]] = [t.paper, t.body]));
    const t = Object.values(THEMES)[Math.max(0, names.indexOf(d.theme))];
    for (const [k, v] of Object.entries(t))
      body.style.setProperty("--leaf-" + k, v);
    for (const [k, v] of Object.entries({
      margin: 23,
      leading: 179,
      gap: 0,
      paper: t.paper,
      ink: t.body,
      notes: "开启",
      columns: "单页",
      marks: "全部",
    }))
      d[k] ??= v;
    body.classList.add("leaf");
  }
  const theme = () =>
    Object.values(THEMES)[Math.max(0, Object.keys(palette).indexOf(d.theme))];
  const tone = (k) => (k === "xiaxia" ? theme().xia : theme().zhang);
  function layout() {
    size =
      Number(
        localStorage.getItem(
          body.dataset.readerEngine === "foliate"
            ? "xiaxia-foliate-font-size"
            : "xiaxia-reader-font-size",
        ),
      ) || 19;
    const unit = size + Number(d.tracking || 0),
      margin = Number(d.margin);
    // Mobile innerWidth can include the previous spread's overflowing content after rotation.
    const viewport = document.documentElement.clientWidth || window.innerWidth;
    const want = Math.min(280, Math.max(200, Math.round(viewport * 0.235)));
    rail =
      d.notes === "开启" &&
      d.marks !== "纯正文" &&
      viewport >= 740 &&
      viewport - want - 2 * margin - 64 >= 18 * unit
        ? want
        : 0;
    const space = viewport - (rail ? rail + 52 : 0);
    const spread =
      d.columns === "双页" &&
      space >= 38 * unit + 2 * margin + 40 &&
      viewport > innerHeight;
    const width = Math.min(
      space,
      (spread ? 70 : rail && viewport < 1200 ? 30 : 35) * unit + 2 * margin + (spread ? 40 : 0),
    );
    body.classList.toggle("spread", spread);
    body.classList.toggle("with-rail", !!rail);
    body.style.setProperty("--rail", rail + "px");
    body.style.setProperty("--leaf-width", width + "px");
    body.style.setProperty("--start", Math.max(0, (space - width) / 2) + "px");
    body.style.setProperty("--edge", margin + "px");
    body.style.setProperty("--cols", spread ? 2 : 1);
    if (renderer) format(renderer, size);
    update();
  }
  function format(el, font) {
    if (!el) return;
    renderer = el;
    size = font;
    const line = size * bookStyle.leading;
    const h = content.clientHeight;
    const set = (k, v) => {
      if (el.getAttribute(k) !== String(v)) el.setAttribute(k, v);
    };
    set("margin", Math.max(0, (h % line) / 2) + "px");
    set("gap", body.classList.contains("spread") ? "3%" : "0%");
    set("max-column-count", body.classList.contains("spread") ? 2 : 1);
    set(
      "max-inline-size",
      Math.ceil(35 * (font + bookStyle.tracking) + bookStyle.margin * 2) + "px",
    );
  }
  function publicationCSS() {
    return (
      "body{padding:0!important;max-width:none!important;font-family:" +
      (bookStyle.family === "serif" ? "Songti SC,SimSun,serif" : "sans-serif") +
      ";} :where(body>p:not([class],[style],[align]):not(:lang(en))){text-indent:2em} p{margin-block-start:0;orphans:1;widows:1} ::selection{background:" +
      theme().selection +
      "} a{color:" +
      theme().zhang +
      "} img,svg{max-height:80vh;object-fit:contain}"
    );
  }
  function update() {
    version++;
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        paint(version);
      });
  }
  async function locate({ r, x }) {
    let range,
      dx = 0,
      dy = 0;
    if (adapter) {
      const entry = adapter.decorations.get(
        adapter.recordKey({ ...r, kind: x ? "xiaxia" : "user" }),
      );
      if (!entry) return;
      const current = adapter.view?.renderer
        ?.getContents?.()
        .find(
          (c) =>
            c.index ===
            Number(entry.locator.spine_index ?? entry.locator.section_index),
        );
      if (!current) return;
      try {
        range = ranges.get(entry);
        if (range?.startContainer.ownerDocument !== current.doc) {
          range = (
            await adapter.verifyLocator(entry.locator, entry.expectedText)
          ).range;
          ranges.set(entry, range);
        }
      } catch {
        return;
      }
      const box =
        current.doc.defaultView?.frameElement?.getBoundingClientRect();
      if (!box) return;
      dx = box.left;
      dy = box.top;
    } else {
      const marks = content.querySelectorAll(
        x
          ? '[data-thought-id="' + CSS.escape(r.id) + '"]'
          : '[data-annotation-id="' + CSS.escape(r.id) + '"]',
      );
      for (const m of marks) {
        range = document.createRange();
        range.selectNodeContents(m);
        const point = hit(range, 0, 0);
        if (point) return point;
      }
      return;
    }
    return hit(range, dx, dy);
  }
  function hit(range, dx, dy) {
    const box = content.getBoundingClientRect();
    for (const a of range.getClientRects()) {
      const y = a.top + dy + a.height / 2;
      if (
        a.width &&
        y > Math.max(42, box.top) &&
        y < Math.min(innerHeight - 38, box.bottom) &&
        a.right + dx > box.left + 1 &&
        a.left + dx < box.right - 1
      )
        return y;
    }
  }
  async function paint(v) {
    if (!side) return;
    side.hidden = !rail;

    const rows = await Promise.all(
      get()
        .filter(({ r }) => r.scope !== "chapter")
        .map(async (item) => ({ ...item, y: await locate(item) })),
    );
    if (v !== version) return;
    visible = rows.filter((i) => i.y != null).sort((a, b) => a.y - b.y);
    const dots = $(".leaf-dots");
    if (!rail) side.replaceChildren();
    dots.replaceChildren();
    if (!rail) {
      const groups = [];
      for (const item of visible) {
        const group = groups.at(-1);
        if (group && item.y - group[0].y < 24) group.push(item);
        else groups.push([item]);
      }
      for (const group of groups) {
        const [{ r, x, y }] = group;
        const dot = button(
          dots,
          group.length > 1 ? String(group.length) : "",
          () => {
            if (group.length === 1) return window.openMark(r);
            const dialog = make(body, "dialog", null, "trace-picker");
            button(dialog, "关闭", () => dialog.close());
            for (const { r, x } of group)
              button(
                dialog,
                (x ? "知夏" : "张先生") +
                  " · " +
                  (r.comment || r.content || r.selected_text || "划线").slice(
                    0,
                    45,
                  ),
                () => {
                  dialog.close();
                  window.openMark(r);
                },
              );
            dialog.onclose = () => dialog.remove();
            dialog.showModal();
          },
        );
        dot.style.top = y + "px";
        dot.style.color = tone(x ? "xiaxia" : "user");
        dot.ariaLabel =
          group.length > 1
            ? group.length + " 条批注"
            : (x ? "知夏" : "张先生") + "的批注";
      }
      return;
    }
    const top = side.scrollTop;
    side.replaceChildren();
    side.classList.toggle("listing", list);
    let bottom = 52,
      extra = 0;
    if (list)
      button(side, "返回原文位置", () => {
        list = false;
        update();
      });
    for (const { r, x, y } of visible) {
      const a = make(side, "section", null, "entry");
      a.dataset.trace = r.id;
      a.classList.toggle(
        "current-trace",
        r.id === $("#discussion").dataset.key,
      );
      const pos = Math.max(bottom, y - 10);
      a.style.top = pos + "px";
      a.style.setProperty("--stem", y - pos + "px");
      a.style.setProperty("--author", tone(x ? "xiaxia" : "user"));
      const when = new Date(r.created_at);
      make(
        a,
        "strong",
        (x ? "知夏" : "张先生") +
          "　" +
          (isNaN(when)
            ? ""
            : when.toLocaleTimeString("zh-CN", {
                hour: "2-digit",
                minute: "2-digit",
              })),
      );
      const p = make(
        a,
        "p",
        r.comment || r.content || r.selected_text || "划线",
      );
      const open = expanded === r.id;
      if (open) p.classList.add("full");
      if (open || p.scrollHeight > p.clientHeight + 1)
        button(a, open ? "收起" : "展开", () => {
          expanded = open ? null : r.id;
          update();
        });
      button(a, "讨论 · 回复", () => window.openMark(r));
      if (!list && (extra || pos + a.offsetHeight > innerHeight - 88)) {
        a.remove();
        extra++;
        continue;
      }
      bottom = pos + a.offsetHeight + 12;
    }
    if (extra)
      button(side, "本页另有 " + extra + " 条", () => {
        list = true;
        update();
      }).className = "overflow";
    side.scrollTop = top;
  }
  function source(fn, engine) {
    get = fn;
    adapter = engine;
    window.turnController.start(engine,d,active);
    layout();
  }
  const active = () =>
    document.querySelector("dialog[open],.toc-drawer.open") ||
    !getSelection().isCollapsed ||
    adapter?.view?.renderer
      ?.getContents?.()
      .some((c) => c.doc.getSelection()?.isCollapsed === false);
  function menu(on) {
    body.classList.toggle("tools", on);
    if (!on) $("#reader-menu").hidden = true;
  }
  function bind(doc) {
    window.turnController.bind(doc);
    doc.addEventListener("click", (e) => {
      if (
        active() ||
        e.defaultPrevented ||
        e.target.closest(
          "a,button,mark,input,dialog,select,textarea,aside,nav,header,summary,[role=button]",
        )
      )
        return;
      const x =
        doc === document
          ? e.clientX / innerWidth
          : (e.clientX +
              doc.defaultView.frameElement.getBoundingClientRect().left -
              content.getBoundingClientRect().left) /
            content.clientWidth;
      if (x > 0.14 && x < 0.86)
        setTimeout(() => {
          if (!active()) menu(!body.classList.contains("tools"));
        }, 35);
    });
    doc.addEventListener("load", update, true);
    if (doc !== document)
      doc.addEventListener(
        "keydown",
        (e) => {
          if (active() || e.target.closest("a,input,textarea,select,button"))
            return;
          if (e.key === "m") menu(!body.classList.contains("tools"));
          if (
            adapter?.flow === "paginated" &&
            ["ArrowRight", "ArrowLeft"].includes(e.key)
          ) {
            e.preventDefault();
            e.stopImmediatePropagation();
            $(e.key === "ArrowRight" ? "#page-next" : "#page-previous").click();
          }
        },
        true,
      );
    doc.fonts?.ready.then(update);
    doc.fonts?.addEventListener("loadingdone", update);
  }
  async function save(patch) {
    await window.flushRound?.();
    localStorage.setItem("study-paper", JSON.stringify({ ...d, ...patch }));
    location.reload();
  }
  function bookmarks() {
    const book_id = body.dataset.bookId,
      round = new URLSearchParams(location.search).get("round");
    const drawer = $("#toc-drawer"),
      toc = $("#toc-list"),
      items = make(drawer, "div", null, "bookmarks");
    const tab = button($(".toc-header"), "书签", async () => {
      if (!items.hidden) {
        reset();
        return;
      }
      items.hidden = false;
      toc.hidden = true;
      tab.textContent = "返回目录";
      items.replaceChildren();
      try {
        let off = 0,
          page;
        do {
          page = await request(
            "?kind=bookmark&book_id=" + book_id + "&offset=" + off,
          );
          for (const row of page.items) {
            const a = row.data;
            if (row.archived || a.round !== round || !!a.cfi !== !!adapter)
              continue;
            const line = make(items, "div");
            button(
              line,
              (row.author === "user" ? "张先生" : "知夏") + " · " + a.title,
              async () => {
                $("#toc-close").click();
                if (adapter) await adapter.goTo(a.cfi);
                else {
                  const u = new URL(location.href);
                  u.searchParams.set("chapter_id", a.chapter);
                  u.searchParams.set("block", a.block);
                  location.assign(u);
                }
              },
            );
            if (row.author === "user")
              button(line, "移除", async () => {
                if (confirm("移除这枚书签？")) {
                  await request("", { ...row, archived: true });
                  line.remove();
                }
              });
          }
          off += page.items.length;
        } while (page.more);
        if (!items.children.length) make(items, "p", "本轮还没有书签");
      } catch {
        make(items, "p", "书签读取失败，请重试");
      }
    });
    function reset() {
      items.hidden = true;
      toc.hidden = false;
      tab.textContent = "书签";
    }
    reset();
    $("#toc-button").addEventListener("click", reset);
    async function request(path, value) {
      const res = await fetch(
        "/api/study" + path,
        value
          ? {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(value),
            }
          : {},
      );
      if (!res.ok) throw Error("bookmark");
      return res.json();
    }
    const add = button($(".reader-toolbar"), "添加书签", async () => {
      const anchor = adapter
        ? { cfi: adapter.getCurrentLocator().cfi }
        : {
            chapter: window.currentChapter?.(),
            block: window.currentBlock?.(),
          };
      if (!anchor.cfi && !anchor.block) return;
      add.disabled = true;
      try {
        await request("", {
          kind: "bookmark",
          book_id,
          data: {
            ...anchor,
            round,
            title:
              $(".running span:nth-child(2)").textContent +
              "　" +
              $(".folio span").textContent,
          },
        });
        add.textContent = "已加书签";
      } catch {
        add.textContent = "保存失败";
      }
      setTimeout(() => {
        add.disabled = false;
        add.textContent = "添加书签";
      }, 1800);
    });
    add.className = "leaf-save";
  }
  function mount() {
    make(body, "div", null, "leaf-dots");
    const bar = make(body, "nav", null, "leaf-tools"),
      head = make(body, "div", null, "running"),
      foot = make(body, "div", null, "folio");
    bookmarks();
    const label = make(head, "span"),
      chapter = make(head, "span");
    const chapterNotes = $("#chapter-thoughts");
    const chapterButton = button(foot, "本章想法", () => {
      const picker = make(body, "dialog", null, "trace-picker");
      button(picker, "关闭", () => picker.close());
      Array.from(chapterNotes.children).forEach((target, i) =>
        button(picker, "知夏 · 本章想法 " + (i + 1), () => {
          picker.close();
          target.click();
        }),
      );
      picker.onclose = () => picker.remove();
      picker.showModal();
    });
    chapterButton.hidden = true;
    new MutationObserver(() => {
      chapterButton.hidden =
        chapterNotes.hidden || !chapterNotes.children.length;
    }).observe(chapterNotes, { childList: true, attributes: true });
    const filters = make(head, "select");
    filters.ariaLabel = "显示笔迹";
    for (const [v, n] of Object.entries({
      全部: "双方",
      自己: "仅自己",
      对方: "仅对方",
      纯正文: "隐藏",
    }))
      filters.add(new Option(n, v));
    filters.value = d.marks;
    filters.onchange = () => save({ marks: filters.value });
    const toggle = button(head, "页边笔记", () =>
      save({ notes: d.notes === "开启" ? "关闭" : "开启" }),
    );
    toggle.setAttribute("aria-pressed", d.notes === "开启");
    const meter = make(foot, "span"),
      page = make(foot, "span");
    foot.prepend(meter);
    const sync = () => {
      label.textContent = $("#reader-book-title").textContent;
      chapter.textContent = $("#reader-chapter-title").textContent;
      if (chapter.textContent === label.textContent) chapter.textContent = "";
      const w = parseFloat($("#reader-progress span").style.width);
      meter.textContent = Number.isFinite(w) ? Math.round(w) + "%" : "";
      const pg = adapter?.view?.renderer;
      page.textContent = adapter
        ? pg?.getContents?.().length &&
          pg.pages > 2 &&
          adapter.flow === "paginated"
          ? pg.page + " / " + (pg.pages - 2)
          : ""
        : body.classList.contains("reader-paginated")
          ? $("#page-status").textContent
          : "";
      bar.style.setProperty("--read", (w || 0) + "%");
      update();
    };
    for (const el of document.querySelectorAll("#font-up,#font-down"))
      el.addEventListener("click", () => queueMicrotask(layout));
    const ob = new MutationObserver(sync);
    for (const el of document.querySelectorAll(
      "#reader-book-title,#reader-chapter-title,#reader-progress span,#page-status,#chapter-content",
    ))
      ob.observe(el, {
        childList: true,
        subtree: true,
        attributes: el !== content,
      });
    sync();
    const row = make(bar, "div");
    const prev = button(row, "上一章", () => $("#previous-chapter").click());
    const progress = make(row, "span", meter.textContent);
    new MutationObserver(
      () => (progress.textContent = meter.textContent),
    ).observe(meter, { childList: true });
    const next = button(row, "下一章", () => $("#next-chapter").click());
    const controls = () => {
      prev.disabled = $("#previous-chapter").disabled;
      next.disabled = $("#next-chapter").disabled;
    };
    new MutationObserver(controls).observe($(".chapter-navigation"), {
      attributes: true,
      subtree: true,
    });
    controls();
    const actions = make(bar, "div");
    button(actions, "目录", () => {
      menu(false);
      $("#toc-button").click();
    });
    button(actions, "主题", () => settings(true));
    button(actions, "批注", () => $("#annotations-overview-link").click());
    button(actions, "设置", () => settings(false));
    function settings(colors) {
      menu(false);
      $("#paper-open").click();
      const box = $("#paper-dialog"),
        title = make(box, "h3", colors ? "纸张主题" : "阅读设置");
      box.prepend(title);
      const opts = make(box, "div", null, "swatches");
      title.after(opts);
      const advanced = make(box, "details");
      make(advanced, "summary", "更多排版与背景");
      const close = box.querySelector("button");
      title.append(close);
      const labels = [...box.querySelectorAll(":scope > label")];
      for (const n of ["行距", "翻页", "横屏", "笔迹", "页边笔记"]) {
        const field = labels.find((l) => l.firstChild.textContent === n);
        box.insertBefore(field, advanced);
      }
      for (const field of labels)
        if (
          !["行距", "翻页", "横屏", "笔迹", "页边笔记"].includes(
            field.firstChild.textContent,
          )
        )
          advanced.append(field);
      for (const b of [...box.querySelectorAll(":scope > button")])
        box.append(b);
      Object.entries(palette).forEach(([theme, [paper, ink]], i) => {
        const b = button(opts, ["米白", "苔庭", "蔷薇", "月色"][i], () =>
          save({ theme, paper, ink }),
        );
        Object.assign(b.style, {
          background: paper,
          color: ink,
          border: "1px solid currentColor",
        });
      });
      const label = make(box, "label", "字号"),
        input = make(label, "input");
      Object.assign(input, { type: "range", min: 15, max: 28, value: size });
      const num = make(label, "span", String(size));
      input.oninput = () => (num.textContent = input.value);
      opts.after(label);

      const apply = [...box.querySelectorAll("button")].find(
        (b) => b.textContent === "应用",
      );
      apply.addEventListener(
        "click",
        () => {
          for (const k of ["reader", "foliate"])
            localStorage.setItem("xiaxia-" + k + "-font-size", input.value);
        },
        true,
      );
      box.scrollTop = 0;
    }
    for (const h of form.querySelectorAll("h3"))
      h.textContent = h.textContent.includes("林") ? "知夏" : "张先生";
    $("#trace-actions-menu").before($("#discussion"));
    panel.addEventListener("close", () => {
      content.style.translate = "";
      update();
    });
    for (const el of document.querySelectorAll(".page-turn"))
      el.addEventListener(
        "click",
        (e) => {
          if (active()) e.stopImmediatePropagation();
        },
        true,
      );
    addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape") menu(false);
        if (
          adapter?.flow === "paginated" &&
          !active() &&
          !e.target.closest("select,input,textarea") &&
          ["ArrowRight", "ArrowLeft"].includes(e.key)
        ) {
          e.preventDefault();
          e.stopImmediatePropagation();
          $(e.key === "ArrowRight" ? "#page-next" : "#page-previous").click();
        }
        if (
          (active() || e.target.closest("select,input,textarea")) &&
          ["ArrowLeft", "ArrowRight", "PageDown", "PageUp"].includes(e.key)
        )
          e.stopImmediatePropagation();
        if (
          !active() &&
          e.key === "m" &&
          !e.target.closest("input,select,textarea")
        )
          menu(!body.classList.contains("tools"));
      },
      true,
    );
    addEventListener("resize", layout);
    addEventListener(
      "scroll",
      (e) => {
        if (e.target === document || e.target === content) update();
      },
      true,
    );
    for (const el of document.querySelectorAll(".page-turn")) {
      el.addEventListener(
        "pointerdown",
        (e) => {
          if (active()) {
            e.preventDefault();
            e.stopImmediatePropagation();
          }
        },
        true,
      );
    }
    new ResizeObserver(update).observe(content);
    layout();
  }
  function reply(area, post) {
    for (const el of side.querySelectorAll(".entry"))
      el.classList.toggle(
        "current-trace",
        el.dataset.trace === area.dataset.key,
      );
    const line = make(area, "div", null, "write");
    queueMicrotask(() => {
      if (
        !$("#thought-user-reply-section").hidden &&
        !get().find((i) => i.r.id === area.dataset.key)?.r.user_response
      )
        $("#thought-user-reply-section").hidden = true;
      $("#annotation-kind").textContent = "讨论";
    });
    for (const b of [...area.querySelectorAll(":scope > button")])
      $("#trace-actions-menu").append(b);
    const box = make(line, "textarea");
    box.ariaLabel = "写下回复";
    box.placeholder = "写下回复…";
    box.rows = 1;
    const send = button(line, "发送", async () => {
      if (!box.value.trim()) return;
      send.disabled = true;
      try {
        await post({}, box.value);
      } catch {
        send.disabled = false;
        send.textContent = "重试";
      }
    });
    const item = get().find((i) => i.r.id === area.dataset.key);
    if (item)
      locate(item).then((y) => {
        if (
          panel.open &&
          area.dataset.key === item.r.id &&
          innerWidth < 740 &&
          y > innerHeight * 0.64
        )
          content.style.translate =
            "0 " + Math.round(innerHeight * 0.48 - y) + "px";
      });
  }
  window.leaf = {
    layout,
    mount,
    configure,
    bind,
    reply,
    source,
    update,
    format,
    publicationCSS,
    tone,
  };
})();
