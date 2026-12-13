(() => {
  "use strict";
  const $ = (s) => document.querySelector(s),
    book_id = document.body.dataset.bookId,
    round_id = new URLSearchParams(location.search).get("round");
  window.roundQuery = round_id ? "?round=" + encodeURIComponent(round_id) : "";
  const key = "study-paper",
    d = JSON.parse(localStorage.getItem(key) || "{}");
  const palette = {
    古典纸页: ["#f3ecdf", "#3f3933"],
    苔庭新绿: ["#e1eadc", "#293a30"],
    薄暮蔷薇: ["#f2e2df", "#4f333c"],
    深夜月色: ["#1e2733", "#e1e5ed"],
  };
  window.leaf?.configure(d,palette);
  const color = (v, def) => (/^#[0-9a-f]{6}$/i.test(v) ? v : def);
  const paper = color(d.paper, "#f3ecdf"),
    ink = color(d.ink, "#3f3933"),
    family = d.font === "黑体" ? "sans-serif" : "serif",
    margin = Number(d.margin ?? 12),
    leading = Number(d.leading || 190) / 100,
    tracking = Number(d.tracking || 0),
    gap = Number(d.gap ?? 110) / 100;
  const root = document.documentElement,
    side = $("#marginalia");
  const background =
    d.image && /^[a-f0-9-]{36}$/.test(d.image)
      ? "linear-gradient(" +
        paper +
        Math.round(255 * (1 - d.opacity / 100))
          .toString(16)
          .padStart(2, "0") +
        "," +
        paper +
        Math.round(255 * (1 - d.opacity / 100))
          .toString(16)
          .padStart(2, "0") +
        "),url(" +
        location.origin +
        "/api/study/media/" +
        d.image +
        ") center / cover fixed"
      : paper;
  window.bookStyle = {
    paper,
    ink,
    family,
    margin,
    leading,
    tracking,
    gap,
    background,
    columns: d.columns === "单页" ? 1 : 2,
  };
  const css = document.createElement("style");
  document.head.append(css);
  css.textContent =
    ".reader-page{--paper:" +
    paper +
    ";--ink:" +
    ink +
    ";background:" +
    background +
    "!important;color:" +
    ink +
    "}.reader-page:not(.foliate-reader-page) .reader-shell{padding-inline:" +
    margin +
    "px}.reader-page .chapter-content{font-family:" +
    family +
    ";color:" +
    ink +
    ";line-height:" +
    leading +
    ";letter-spacing:" +
    tracking +
    "px}.chapter-content p{margin-bottom:" +
    gap +
    "em}" +
    (d.columns === "双页"
      ? "@media(min-width:850px){body.reader-paginated .reader-shell{width:min(96%,1350px)}body.reader-paginated #chapter-content{column-count:2;column-width:auto}}"
      : "");
  function button(node, title, click) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = title;
    b.onclick = click;
    node.append(b);
    return b;
  }
  function para(root, text) {
    const p = document.createElement("p");
    p.textContent = text;
    root.append(p);
    return p;
  }
  async function api(s, body) {
    const r = await fetch(
      "/api/study" + s,
      body
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        : {},
    );
    const j = await r.json();
    if (!r.ok) throw Error(j.error);
    return j;
  }
  const memory = (extra = {}) => api("/round", { round_id, book_id, ...extra });
  let ids;
  window.roundProgress = async (k) => {
    const j = await memory();
    ids = j.trace_ids;
    return j.states.find((r) => r.owner === "user")?.[k];
  };
  window.roundPanel = async (chapter) => {
    const state = await memory(),
      box = $("#paper-dialog");
    box.replaceChildren();
    button(box, "关闭", () => box.close());
    if (!box.open) box.showModal();
    para(
      box,
      state.shared_completed
        ? "共同读完 · " + (state.revealed ? "已揭晓" : "等待双方写好")
        : "本轮重读",
    );
    for (const r of state.states) {
      para(
        box,
        (r.owner === "user" ? "张先生" : "林知夏") +
          " 已确认 " +
          r.completed.length +
          " 章 " +
          (r.finished_at ? " · 完成" : ""),
      );
      if (r.reflection) para(box, r.rating + " / 5　" + r.reflection);
      if (r.letter) para(box, r.letter);
    }
    const publication = document.body.dataset.readerEngine === "foliate";
    if (publication)
      chapter = state.states.find((s) => s.owner === "user")?.publication
        ?.chapter_id;
    if (chapter && !state.states.find(r=>r.owner==="user")?.completed.includes(chapter))
      button(box, "确认本章已读", async () => {
        await memory({ chapter_id: chapter, publication });
        window.roundPanel();
      });
    if (
      !state.revealed &&
      state.states.some((r) => r.owner === "user" && r.finished_at)
    )
      button(box, "写读后话", async () => {
        const reflection = prompt("读后话"),
          rating = Number(prompt("1–5 分"));
        if (reflection && rating) {
          await memory({ reflection, rating });
          window.roundPanel();
        }
      });
    if (
      state.revealed &&
      !state.states.some((s) => s.owner === "user" && s.letter)
    )
      button(box, "写封底信", async () => {
        const letter = prompt("写封信");
        if (letter) {
          await memory({ letter });
          window.roundPanel();
        }
      });
  };
  if (round_id) {
    const a = $("#after-reading-link");
    a.removeAttribute("href");
    a.textContent = "本轮记录";
    a.onclick = async () => {
      await window.flushRound?.();
      await window.roundPanel(window.currentChapter?.());
    };
  }
  window.leaf?.mount(d);
  $("#paper-open").onclick = () => {
    const box = $("#paper-dialog");
    box.replaceChildren();
    button(box, "关闭", () => box.close());
    const fields = {};
    function add(k, n, v, opts, min, max) {
      const row = document.createElement("label");
      row.textContent = n;
      const f = document.createElement(
        Array.isArray(opts) ? "select" : "input",
      );
      row.append(f);
      box.append(row);
      if (Array.isArray(opts)) for (const t of opts) f.add(new Option(t, t));
      else Object.assign(f, { type: opts, min, max });
      f.value = d[k] ?? v;
      fields[k] = f;
      return f;
    }
    const theme = add("theme", "主题", "古典纸页", Object.keys(palette));
    add("paper", "纸张", paper, "color");
    add("ink", "墨色", ink, "color");
    theme.onchange = () => {
      [fields.paper.value, fields.ink.value] = palette[theme.value];
    };
    add("font", "字体", "宋体", ["宋体", "黑体"]);
    add("margin", "页边距", 12, "range", 0, 64);
    add("leading", "行距", 190, "range", 120, 260);
    add("tracking", "字距", 0, "range", 0, 8);
    add("gap", "段距", 110, "range", 0, 220);
    add("columns", "横屏", "双页", ["单页", "双页"]);
    add("turn", "翻页", "平滑", ["平滑", "卷页", "连续滚动"]);
    add("marks", "笔迹", "全部", ["全部", "自己", "对方", "纯正文"]);
    add("spoilers", "防剧透", "关闭", ["关闭", "开启"]);
    add("notes", "页边笔记", "关闭", ["关闭", "开启"]);
    if (round_id) add("history", "历史笔迹", "全部", ["全部", "本轮"]);
    const upload = add("upload", "背景图片", "", "file");
    upload.accept = "image/jpeg,image/png,image/webp";
    add("opacity", "图片浓度", 12, "range", 0, 40);
    button(box, "恢复默认", () => {
      localStorage.removeItem(key);
      for (const k of [
        "xiaxia-reader-mode",
        "xiaxia-foliate-flow",
        "xiaxia-reader-font-size",
        "xiaxia-foliate-font-size",
      ])
        localStorage.removeItem(k);
      location.reload();
    });
    button(box, "应用", async () => {
      if (upload.files.length) {
        const fd = new FormData();
        fd.append("file", upload.files[0]);
        const r = await fetch("/api/study/media", { method: "POST", body: fd });
        if (!r.ok) return alert("图片上传失败");
        d.image = (await r.json()).id;
      }
      for (const [k, f] of Object.entries(fields))
        if (k !== "upload") d[k] = f.value;
      localStorage.setItem(key, JSON.stringify(d));
      const scroll = d.turn === "连续滚动";
      localStorage.setItem(
        "xiaxia-reader-mode",
        scroll ? "scroll" : "paginated",
      );
      localStorage.setItem(
        "xiaxia-foliate-flow",
        scroll ? "scrolled" : "paginated",
      );
      await window.flushRound?.(); location.reload();
    });
    box.showModal();
  };
  window.traceView = async (data, chapter) => {
    const extras = [];
    if (!["自己", "纯正文"].includes(d.marks)) {
      try {
        let result,
          offset = 0;
        do {
          result = await api(
            "?kind=highlight&book_id=" +
              book_id +
              "&offset=" +
              offset +
              (chapter ? "" : "&engine=foliate"),
          );
          for (const row of result.items) {
            const src = row.data.source;
            if (!row.archived && (!chapter || src.chapter_id === chapter.id))
              extras.push({
                ...src,
                id: row.id,
                book_id,
                locator_seed: row.locator_seed,
                scope: "range",
                mark_type: "highlight",
                owner: "xiaxia",
                content: "",
                created_at: row.created_at,
                updated_at: row.created_at,
                studyHighlight: true,
              });
          }
          offset += result.items.length;
        } while (result.more);
      } catch {}
    }
    data.xiaxia_thoughts = [...(data.xiaxia_thoughts || []), ...extras];
    const passed = (r) => {
      const position = window.sight;
      if (!position || !r.end_block_id) return false;
      if (
        r.chapter_id === position.chapter_id &&
        position.block_id &&
        /^b[0-9]+$/.test(r.end_block_id)
      )
        return (
          Number(r.end_block_id.slice(1)) < Number(position.block_id.slice(1))
        );
      const index = r.engine_locator?.browser_truth?.section_index;
      return (
        Number.isInteger(index) &&
        Number.isInteger(position.section_index) &&
        index < position.section_index
      );
    };

    const visible = (r) => !ids || d.history !== "本轮" || ids.includes(r.id);
    const guard = d.spoilers === "开启";
    data.annotations = ["纯正文", "对方"].includes(d.marks)
      ? []
      : (data.annotations || [])
          .filter(visible)
          .map((r) =>
            guard || d.marks === "自己" ? { ...r, xiaxia_response: null } : r,
          );
    data.xiaxia_thoughts = ["纯正文", "自己"].includes(d.marks)
      ? []
      : data.xiaxia_thoughts.filter((r) => visible(r) && (!guard || passed(r)));
    if(window.leaf) return window.leaf.update();
    side.hidden = d.notes !== "开启";
    side.replaceChildren();
    if (!side.hidden) {
      button(side, "收起", () => (side.hidden = true));
      for (const r of [...data.annotations, ...data.xiaxia_thoughts]) {
        const line = document.createElement("details"),
          summary = document.createElement("summary");
        const t = r.comment || r.content || r.selected_text || "划线";
        summary.textContent =
          (r.content ? "🐱 " : "🐶 ") +
          t.slice(0, 26) +
          (t.length > 26 ? "…" : "");
        line.append(summary);
        para(line, t);
        button(line, "讨论", () => window.openMark(r));
        side.append(line);
      }
    }
  };
  window.thread = async (r) => {
    const area = $("#discussion");
    if(window.leaf)for(const b of document.querySelectorAll('#trace-actions-menu > button'))b.remove()
    area.dataset.key = r.id;
    area.replaceChildren();
    if (r.selected_text)
      button(area, "制作书摘", () => window.studio(r, book_id));
    if (d.spoilers === "开启" || d.marks === "纯正文") return;
    const parent = r.id;
    if (r.selected_text)
      button(area, "收藏原文", async () => {
        await api("", { kind: "collection", book_id, data: { source: r } });
        alert("已收藏");
      });
    async function post(row, text, archived = false) {
      if (!text?.trim()) return;
      await api("", {
        id: crypto.randomUUID(),
        ...row,
        data: { text },
        parent,
        book_id,
        kind: "reply",
        archived,
      });
      if(area.dataset.key === parent) window.thread(r);
    }
    if(window.leaf) window.leaf.reply(area,post); else button(area, "续写讨论", () => post({}, prompt("写一条回复")));
    let rows = [],
      page;
    do {
      page = await api(
        "?kind=reply&parent=" + parent + "&offset=" + rows.length,
      );
      rows.push(...page.items);
    } while (page.more);
    if (area.dataset.key !== parent) return;
    for (const row of rows.reverse()) {
      if (
        row.archived ||
        (d.marks === "自己" && row.author !== "user") ||
        (d.marks === "对方" && row.author === "user")
      )
        continue;
      const p = para(
        area,
        (row.author === "user" ? "张先生 " : "知夏 ") +
          (window.leaf ? new Date(row.created_at).toLocaleString("zh-CN",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"}) : row.created_at) +
          "　" +
          row.data.text,
      );
      if (row.author === "user") {
        button(p, "编辑", () => post(row, prompt("修改", row.data.text)));
        button(
          p,
          "删除",
          () => confirm("撤下这条回复？") && post(row, row.data.text, true),
        );
      }
    }
  };
  window.bindReadingPage = (doc) => {
    if(window.leaf)return window.leaf.bind(doc);
    doc.addEventListener("click", (e) => {
      if (
        doc.getSelection()?.isCollapsed &&
        ["BODY", "ARTICLE", "MAIN", "HTML"].includes(e.target.tagName) &&
        !e.target.closest("dialog")
      )
        document.body.classList.toggle("immersive");
    });
  };
  window.bindReadingPage(document);
  if (d.spoilers === "开启")
    $("#annotations-overview-link").textContent = "书页痕迹 · 已隐藏对方";
  if (window.leaf) return;
  if (
    d.turn !== "卷页" ||
    matchMedia("(prefers-reduced-motion: reduce)").matches ||
    !document.startViewTransition
  )
    return;
  let busy = false;
  const crease = document.createElement("div");
  crease.id = "fold";
  document.body.append(crease);
  for (const dir of [-1, 1]) {
    const b = $(dir === 1 ? "#page-next" : "#page-previous");
    let start = 0,
      p = 0,
      active = false,
      release = null;
    function paint(value) {
      p = value;
      const x = dir === 1 ? 100 - p * 100 : p * 100,
        w = Math.sin(p * Math.PI) * 21;
      root.style.setProperty(
        "--cut",
        dir === 1
          ? "polygon(0 0," +
              (x + w * 0.26) +
              "% 0," +
              x +
              "% 65%," +
              (x - w * 0.4) +
              "% 100%,0 100%)"
          : "polygon(100% 0," +
              (x - w * 0.26) +
              "% 0," +
              x +
              "% 65%," +
              (x + w * 0.4) +
              "% 100%,100% 100%)",
      );
      root.style.setProperty(
        "--bend",
        "translateX(" +
          (x - (dir === 1 ? w : 0)) +
          "vw) scaleX(" +
          (dir * w) / 24 +
          ")",
      );
    }
    async function curl() {
      if (busy || b.disabled) return;
      busy = true;
      root.classList.add("curl");
      paint(0.001);
      const end = new Promise((resolve) => (release = resolve));
      const vt = document.startViewTransition(async () => {
        await Promise.race([
          window.turnPaper(dir),
          new Promise((r) => setTimeout(r, 240)),
        ]);
      });
      try {
        await vt.ready;
        const commit = await end,
          from = p,
          time = performance.now();
        await new Promise((resolve) =>
          requestAnimationFrame(function tick(t) {
            const a = Math.min(1, (t - time) / 350);
            paint(
              from +
                ((commit ? 1 : 0) - from) * (0.5 - 0.5 * Math.cos(Math.PI * a)),
            );
            if (a < 1) requestAnimationFrame(tick);
            else resolve();
          }),
        );
        if (!commit) await window.turnPaper(-dir);
      } catch {
        if (!(await end)) await window.turnPaper(-dir);
      } finally {
        vt.skipTransition();
        root.classList.remove("curl");
        busy = false;
        release = null;
      }
    }
    b.style.touchAction = "none";
    b.onpointerdown = (e) => {
      if (
        busy ||
        !window.turnPaper ||
        document.querySelector("dialog[open]") ||
        !getSelection().isCollapsed
      )
        return;
      start = e.clientX;
      active = true;
      b.setPointerCapture(e.pointerId);
    };
    b.onpointermove = (e) => {
      if (!active) return;
      const v = ((start - e.clientX) * dir) / innerWidth;
      if (v > 0.03 && !busy) curl();
      if (busy) paint(Math.min(0.98, Math.max(0.001, v)));
    };
    b.onpointerup = () => {
      if (active) release?.(p > 0.24);
      active = false;
    };
    b.onpointercancel = () => {
      active = false;
      release?.(false);
    };
    b.addEventListener(
      "click",
      (e) => {
        if (!window.turnPaper) return;
        e.stopImmediatePropagation();
        if (!busy) {
          curl();
          release?.(true);
        }
      },
      true,
    );
    document.addEventListener(
      "keydown",
      (e) => {
        if (
          e.key === (dir === 1 ? "ArrowRight" : "ArrowLeft") &&
          !b.hidden &&
          !document.querySelector("dialog[open]") &&
          getSelection().isCollapsed
        ) {
          e.preventDefault();
          e.stopImmediatePropagation();
          b.click();
        }
      },
      true,
    );
  }
})();
