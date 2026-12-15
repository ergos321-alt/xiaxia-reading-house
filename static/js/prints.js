// One local proof and one save menu for all editions.
(() => {
  const colors = {
    moon: "#c9c6c8",
    garden: "#e0cab1",
    mist: "#c4cec0",
    orchard: "#d3d9bc",
    cape: "#dfc6b1",
    home: "#d8c4af",
    hare: "#c8d0c5",
    iris: "#d9ccd4",
    snow: "#c9d0d0",
  };
  const photoKey = (k) => ["original", "mount"].includes(k);
  const hiddenNotes = () => {
    try {
      return (
        JSON.parse(localStorage.getItem("study-paper") || "{}").spoilers ===
        "开启"
      );
    } catch {
      return true;
    }
  };
  const icon = (path) =>
    '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' +
    path +
    '"/></svg>';
  const base = "/api/study";
  async function call(path, body, signal) {
    const init = { signal };
    if (body) {
      init.method = "POST";
      if (body instanceof FormData) init.body = body;
      else {
        init.body = JSON.stringify(body);
        init.headers = { "Content-Type": "application/json" };
      }
    }
    const r = await fetch(base + path, init);
    if (!r.ok) {
      const code = (await r.json().catch(() => ({}))).error;
      const e = new Error(
        {
          proof_changed: "原文信息或感想更新了，请检查新预览后再保存。",
          version_conflict: "这张书摘已被更新，请从画廊重新打开。",
          print_too_long: "这段文字超过单张尺寸，请换一种版式或缩短选文。",
          invalid_study_input: "请检查图片，或返回原书重新选文。",
        }[code] ||
          (r.status === 401 ? "请重新登录。" : "暂时无法完成，请重试。"),
      );
      e.code = code;
      throw e;
    }
    return r;
  }
  window.studio = async function (
    source,
    book_id,
    old,
    lines,
    upgrade = false,
  ) {
    const raw =
      lines ||
      old?.data.lines ||
      source.selected_text ||
      source.engine_locator?.text?.highlight ||
      "";
    const previous = old?.data.style || {};
    const families = [
      ["古典书笺", "letter", "thread", "藏书笺", "线装"],
      ["文艺日历", "calendar", "almanac", "岁时", "月相"],
      ["摄影书摘", "photo", "frame", "天光", "留影"],
      ["双人共读", "pair", "duet", "两封短札", "对页"],
      ["极简书摘", "minimal", "type", "句读", "巨字"],
    ];
    const family = (k) => families.find((f) => f[1] === k || f[2] === k);
    const classic = (k) => k === "free" || !!family(k);
    const usesPhoto = (k) =>
      photoKey(k) || ["free", "photo", "frame"].includes(k);
    let key =
      old && !upgrade ? previous.print || previous.edition || "free" : "moon";
    let tint = previous.tint || "",
      day = previous.day || new Intl.DateTimeFormat("sv-SE").format(new Date());
    const fields = {};
    let media = old?.data.media || null,
      candidate = media,
      proof,
      url,
      requestId = 0,
      revision = old,
      busy = false;
    const id = old?.id || crypto.randomUUID(),
      controller = new AbortController();
    const request = (path, body) => call(path, body, controller.signal);
    const dialog = document.createElement("dialog");
    dialog.className = "rh-prints";
    dialog.setAttribute("aria-label", "书摘预览");
    document.body.append(dialog);
    const host = document.createElement("div");
    dialog.append(host);
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML =
      '<link rel="stylesheet" href="/static/css/prints.css?v=5">' +
      '<main><header><button id="back" aria-label="返回">' +
      icon("M15 5 8 12l7 7") +
      "</button>书摘预览<span></span></header>" +
      '<div id="view"><button id="paper" aria-label="放大或还原"><img alt="书摘成品" hidden></button></div>' +
      '<div id="msg" role="status" hidden></div><footer><button id="save" disabled>' +
      icon("M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5") +
      '保存</button><i></i><button id="choose">' +
      icon("M4 6h13v15H4zM8 3h12v13M4 17l5-5 3 3 2-2 3 3") +
      "更换模板</button></footer></main>" +
      '<dialog id="sheet" aria-label="更换模板"><div class="head"><nav><button id="art">插画</button><button id="photos">我的图片</button><button id="legacy">经典版式</button></nav><button aria-label="收起" class="dismiss">' +
      icon("M6 6l12 12M6 18 18 6") +
      '</button></div><section id="illustrations"><div id="list" class="rail"></div></section>' +
      '<section id="custom" hidden><div class="tools"><button class="upload">＋ 相册选图</button><button id="keep" hidden>保存为私人模板</button><div id="formats"></div></div><div id="history" class="rail"></div><button id="more" hidden>查看更多</button></section>' +
      '<section id="editions" hidden><div id="families" class="rail"></div><div class="tools"><button id="variant"></button><button class="upload">选照片</button><button id="advanced">高级设置</button></div><div id="extras" hidden><div id="tints" class="tools"></div><button id="free">自由排版</button><section id="fields" hidden></section><div id="presets"><button id="preset">存为模板</button></div></div></section>' +
      '<input id="file" type="file" hidden accept="image/png,image/jpeg,image/webp"><label id="noteLine"><input type="checkbox" id="notes">附同段感想</label><p id="hint" role="status"></p></dialog>' +
      '<dialog id="saved" aria-label="保存书摘"><div class="head"><strong>保存书摘</strong><button class="dismiss" aria-label="完成">' +
      icon("M6 6l12 12M6 18 18 6") +
      '</button></div><div class="actions"><a download="书摘.jpg">下载图片</a><button id="collect">收藏至画廊</button><button hidden id="gallery">查看画廊</button></div></dialog>';
    // Isolate the studio from reader overrides and study furniture selectors.
    dialog.style.cssText =
      "position:fixed;inset:0;width:100vw;max-width:none;height:100dvh;max-height:none;margin:0;padding:0;border:0;border-radius:0;background:#b9ccd6;overflow:hidden;box-shadow:none";
    const $ = (s) => root.querySelector(s),
      sheet = $("#sheet"),
      saved = $("#saved"),
      save = $("#save"),
      notes = $("#notes"),
      hint = $("#hint");
    function say(s) {
      $("#msg").textContent = s;
      $("#msg").hidden = !s;
    }
    const status = (e) =>
      e.name === "AbortError"
        ? ""
        : e instanceof TypeError
          ? "网络连接失败，请重试。"
          : e.message;
    const noteAllowed = () => notes.checked && !hiddenNotes();
    notes.disabled = hiddenNotes();
    notes.checked = !notes.disabled && (old?.data.style?.notes ?? true);
    if (notes.disabled)
      $("label").lastChild.textContent = "防剧透已隐藏同段感想";
    const styleFor = (k) => {
      const attach =
        ["moon", "home", "pair", "duet"].includes(k) && noteAllowed();
      if (k === "free")
        return {
          ...Object.fromEntries(
            Object.entries(fields).map(([name, f]) => [
              name,
              f.type === "checkbox" ? f.checked : f.value,
            ]),
          ),
          day,
          notes: noteAllowed(),
        };
      if (classic(k)) return { edition: k, tint, day, notes: attach };
      return { print: k, notes: attach };
    };
    const payload = (k, pic) => ({
      id,
      kind: "excerpt",
      version: revision?.version || 0,
      book_id,
      parent: old?.parent || null,
      archived: !!old?.archived,
      data: {
        ...old?.data,
        source,
        lines: raw,
        media: usesPhoto(k) ? pic : null,
        style: styleFor(k),
      },
    });
    let img = $("#paper img");
    function fit() {
      if (!(img.naturalWidth || img.width)) return;
      const box = $("#view"),
        w = box.clientWidth * 0.9,
        h = box.clientHeight - 36;
      $("#paper").style.width =
        ($("#paper").classList.contains("zoom")
          ? w
          : Math.min(
              w,
              Math.max(
                Math.min(sheet.open ? 185 : 330, w),
                (h * (img.naturalWidth || img.width)) /
                  (img.naturalHeight || img.height),
              ),
            )) + "px";
    }
    const observer = new ResizeObserver(() => {
      if (sheet.open)
        $("main").style.setProperty("--drawer", sheet.offsetHeight + "px");
      fit();
    });
    observer.observe(sheet);
    observer.observe($("#view"));
    function close() {
      if (!busy) dialog.close();
    }
    dialog.oncancel = (e) => {
      if (busy || sheet.open) {
        e.preventDefault();
        if (sheet.open) sheet.close();
      }
    };
    dialog.onclose = () => {
      controller.abort();

      requestId++;
      for (const image of pending.values()) image.removeAttribute("src");
      pictures.clear();
      for (const url of localPhotos.keys()) URL.revokeObjectURL(url);
      if (img instanceof HTMLCanvasElement) img.width = 0;
      observer.disconnect();
      if (url) URL.revokeObjectURL(url);
      dialog.remove();
    };
    $("#back").onclick = close;
    $("#paper").onclick = () => {
      $("#paper").classList.toggle("zoom");
      fit();
    };
    const pending = new Map(),
      localPhotos = new Map(),
      pictures = new Map(),
      contexts = new Map();
    const engine = import("./compose.js?v=5"),
      studio = import("./studio.js?v=5");
    const context = (withNotes) => {
      if (!contexts.has(withNotes)) {
        const body = payload("home", null);
        body.data.style.notes = withNotes;
        contexts.set(
          withNotes,
          request("/print-context", body)
            .then((r) => r.json())
            .then((info) => {
              if (withNotes && !info.notes.length)
                contexts.set(false, Promise.resolve(info));
              return info;
            })
            .catch((e) => {
              contexts.delete(withNotes);
              throw e;
            }),
        );
      }
      return contexts.get(withNotes);
    };
    function picture(name) {
      if (!name) return null;
      if (!pictures.has(name)) {
        const image = new Image();
        image.src = localPhotos.has(name)
          ? name
          : name.startsWith("/")
            ? name
            : base + "/media/" + name;
        pending.set(name, image);
        const loaded = image
          .decode()
          .then(() => image)
          .catch(() => {
            if (pictures.get(name) === loaded) pictures.delete(name);
            throw Error("图片加载失败，请重试。");
          })
          .finally(() => {
            if (pending.get(name) === image) pending.delete(name);
          });
        pictures.set(name, loaded);
      }
      return pictures.get(name);
    }
    let output,
      originalOnly = false;
    const encode = (canvas, quality = 0.89) =>
      new Promise((resolve, reject) =>
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(Error("图片生成失败，请重试。"))),
          "image/jpeg",
          quality,
        ),
      );
    const collect = $("#collect"),
      keep = $("#keep");
    let titles,
      selected = key;
    const artUrl = (k) => "/study/prints/" + k + "?v=2";
    const editionUrl = (k) => "/study/editions/" + k;
    function sourceFor(k, pic) {
      if (usesPhoto(k))
        return (
          pic ||
          (["photo", "frame"].includes(k) ? editionUrl("lake.jpg") : null)
        );
      if (k === "calendar") return editionUrl("ginkgo.png");
      if (k === "almanac") return editionUrl("fog.jpg");
      return classic(k) ? null : artUrl(k);
    }
    async function preview(k, pic = null, message = "") {
      const token = ++requestId;
      selected = k;
      const style = styleFor(k);
      const src = sourceFor(k, pic);
      for (const [name, image] of pending) {
        if (name !== src && !(k === "moon" && name === artUrl("moon-paper"))) {
          pending.delete(name);
          pictures.delete(name);
          image.removeAttribute("src");
        }
      }
      save.disabled = true;
      proof = output = null;
      $("#preset").disabled = true;
      say("");
      const waiting = setTimeout(() => {
        if (token === requestId) say("正在载入…");
      }, 220);
      highlight(k);
      try {
        if (token > 1) {
          await new Promise((r) => requestAnimationFrame(r));
          if (token !== requestId || !dialog.open) return;
        }
        const infoPromise = context(style.notes);
        // Historic prints keep their stored image even after the plate retires.
        const retired =
          old &&
          previous.print === k &&
          !photoKey(k) &&
          !Object.hasOwn(colors, k);
        const original =
          old?.data.output &&
          (retired ||
            (photoKey(k) && !pic) ||
            (token === 1 && old.data.localPhoto && !pic));
        let next, metadata;
        if (original) {
          next = await picture(old.data.output);
          infoPromise.then((info) => (titles = info.layouts)).catch(() => {});
        } else {
          const [{ render }, helpers, info, art, paper] = await Promise.all([
            engine,
            studio,
            infoPromise,
            picture(src),
            k === "moon" ? picture(artUrl("moon-paper")) : null,
          ]);
          if (token !== requestId || !dialog.open) return;
          titles = info.layouts;
          metadata = info;
          next =
            k === "moon"
              ? helpers.moon(info.moon, art, paper)
              : classic(k)
                ? await helpers.edition(k, info, art, style)
                : render(k, info, art);
        }
        if (token !== requestId || !dialog.open) return;
        if (url) URL.revokeObjectURL(url);
        url = null;
        originalOnly = !!original;
        if (img instanceof HTMLCanvasElement) img.width = 0;
        img.replaceWith(next);
        img = next;
        proof = metadata?.proof;
        key = k;
        media = pic;
        dialog.style.background = colors[key] || "#d7d4c9";
        $("#paper").classList.remove("zoom");
        fit();
        $("#view").scrollTop = 0;
        save.disabled = false;
        $("#preset").disabled = false;
        collect.hidden = originalOnly;
        $("#gallery").hidden = !originalOnly;
        $("#saved strong").textContent = "保存书摘";
        say(original ? "已保留原成品，可直接下载或更换版式。" : message);
      } catch (e) {
        if (token === requestId) say(status(e));
      } finally {
        clearTimeout(waiting);
      }
    }
    function artTile(k, label, action) {
      const slots = [
        "moon",
        "mist",
        "garden",
        "orchard",
        "cape",
        "home",
        "iris",
        "snow",
        "hare",
        "letter",
        "calendar",
        "photo",
        "pair",
        "minimal",
      ];
      const i = slots.indexOf(k);
      if (i < 0) return tile(label, artUrl(k) + "&thumb=1", action);
      const b = tile(label, null, action);
      const icon = b.querySelector("i");
      icon.textContent = { letter: "箋", pair: "札", minimal: "句" }[k] || "";
      icon.setAttribute("aria-hidden", "true");
      icon.style.backgroundSize = slots.length * 100 + "% 100%";
      icon.style.backgroundPosition = (100 * i) / (slots.length - 1) + "% 0";
      icon.className = "swatch";
      return b;
    }
    function tile(label, src, action, chosen = false) {
      const b = document.createElement("button"),
        wrap = document.createElement("i"),
        image = new Image();
      b.className = "tile";
      b.setAttribute("aria-pressed", chosen);
      if (src) {
        image.alt = "";
        image.loading = "lazy";
        image.src = src;
        wrap.append(image);
      } else {
        wrap.textContent = label;
      }
      b.append(wrap, label);
      b.onclick = action;
      return b;
    }
    function input(
      key,
      name,
      value,
      choices,
      type = "range",
      min = 0,
      max = 100,
    ) {
      const l = document.createElement("label");
      l.textContent = name + " ";
      const f = document.createElement(choices ? "select" : "input");
      if (choices) for (const c of choices) f.add(new Option(c, c));
      else Object.assign(f, { type, min, max });
      if (type === "checkbox") f.checked = old?.data.style?.[key] ?? value;
      else f.value = old?.data.style?.[key] ?? value;
      fields[key] = f;
      l.append(f);
      $("#fields").append(l);
    }
    input("theme", "纸样", "古典", ["古典", "日历", "墨白", "图片", "共读"]);
    input("font", "字体", "宋体", ["宋体", "黑体"]);
    input("ratio", "比例", "竖版", ["竖版", "方形", "横版"]);
    input("align", "对齐", "左", ["左", "居中", "右"]);
    input("ink", "文字色", "#39332a", null, "color");
    for (const [k, n, v, lo, hi] of [
      ["size", "字号", 48, 24, 86],
      ["leading", "行距", 165, 130, 230],
      ["position", "文字位置", 50],
      ["zoom", "缩放", 100, 100, 300],
      ["x", "横向取景", 50],
      ["y", "纵向取景", 50],
      ["opacity", "背景浓度", 60],
      ["brightness", "明暗", 100, 10, 180],
      ["mask", "遮罩", 32],
    ])
      input(k, n, v, null, "range", lo, hi);

    for (const [key, name] of [
      ["title", "书名"],
      ["author", "作者"],
      ["date", "日期"],
    ])
      input(key, name, true, null, "checkbox");
    function highlight(k) {
      for (const b of root.querySelectorAll("[data-key]"))
        b.setAttribute(
          "aria-pressed",
          b.dataset.key === k || family(k)?.[1] === b.dataset.key,
        );
      const group = family(k);
      $("#variant").textContent = group
        ? (group[1] === k ? group[3] : group[4]) + " · 换版"
        : "自由排版";
      $("#variant").disabled = !group;
      $("#fields").hidden = k !== "free";
      $("#noteLine").hidden =
        $("#photos").getAttribute("aria-pressed") === "true" ||
        !["moon", "home", "duet", "pair", "free"].includes(k);
      for (const b of root.querySelectorAll("[data-tint]"))
        b.setAttribute("aria-pressed", b.dataset.tint === tint);
    }
    function tab(which) {
      for (const [name, panel] of [
        ["art", "illustrations"],
        ["photos", "custom"],
        ["legacy", "editions"],
      ]) {
        $("#" + name).setAttribute("aria-pressed", name === which);
        $("#" + panel).hidden = name !== which;
      }
      sheet.classList.toggle(
        "expanded",
        which === "legacy" && !$("#extras").hidden,
      );
      sheet.scrollTop = 0;
      hint.textContent = "";
      highlight(selected);
    }
    async function art() {
      tab("art");
      try {
        if (!titles) titles = (await context(noteAllowed())).layouts;
        const list = $("#list");
        if (!list.children.length)
          for (const [k, label] of titles) {
            const b = artTile(k, label, () => preview(k));
            b.dataset.key = k;
            list.append(b);
          }
        highlight(selected);
      } catch (e) {
        hint.textContent = status(e);
      }
    }
    function selectClassic(k) {
      preview(k, usesPhoto(k) ? candidate : null);
    }
    for (const [name, k, v] of families) {
      const b = artTile(k, name, () => selectClassic(selected === k ? v : k));
      b.dataset.key = k;
      $("#families").append(b);
    }
    $("#variant").onclick = () => {
      const f = family(selected);
      if (f) selectClassic(f[1] === selected ? f[2] : f[1]);
    };
    $("#advanced").onclick = () => {
      $("#extras").hidden = !$("#extras").hidden;
      sheet.classList.toggle("expanded", !$("#extras").hidden);
      loadPresets();
    };
    $("#free").onclick = () => selectClassic("free");
    $("#fields").oninput = () => selectClassic("free");
    for (const [color, label] of [
      ["", "原纸"],
      ["#e0e7da", "苔绿"],
      ["#f0dfdc", "浅玫瑰"],
      ["#d7dfe0", "灰蓝"],
    ]) {
      const b = document.createElement("button");
      b.dataset.tint = color;
      b.style.background = color || "#ede4ce";
      b.textContent = label;
      b.onclick = () => {
        tint = color;
        selectClassic(family(selected) ? selected : "letter");
      };
      $("#tints").append(b);
    }
    let loaded = false;
    async function loadPresets() {
      if (loaded) return;
      try {
        loaded = true;
        const { items } = await (await request("?kind=template")).json();
        for (const r of items)
          if (!r.archived) {
            const b = document.createElement("button");
            b.textContent = r.data.title;
            b.onclick = () => {
              const s = r.data.style || {};
              for (const [k, f] of Object.entries(fields))
                if (k in s)
                  f[f.type === "checkbox" ? "checked" : "value"] = s[k];
              tint = s.tint || "";
              candidate = r.data.media || null;
              notes.checked = !notes.disabled && !!s.notes;
              selectClassic(s.edition || "free");
            };
            $("#presets").append(b);
          }
      } catch (e) {
        loaded = false;
        hint.textContent = status(e);
      }
    }
    async function uploadPhoto(pic) {
      if (!localPhotos.has(pic)) return pic;
      const fd = new FormData();
      // Delay encoding a resized source until an explicit private save.
      const source = localPhotos.get(pic);
      fd.append(
        "file",
        source instanceof HTMLCanvasElement
          ? await encode(source, 0.94)
          : source,
      );
      fd.append("compact", "1");
      const { id } = await (await request("/media", fd)).json();
      if (pictures.has(pic)) pictures.set(id, pictures.get(pic));
      if (candidate === pic) candidate = id;
      if (media === pic) media = id;
      return id;
    }
    $("#preset").onclick = async () => {
      const title = prompt("模板名称")?.trim();
      if (!title || save.disabled) return;
      try {
        const style = styleFor(key);
        await request("", {
          kind: "template",
          data: { title, style, media: await uploadPhoto(media) },
        });
        $("#presets").replaceChildren($("#preset"));
        loaded = false;
        loadPresets();
        hint.textContent = "模板已保存";
      } catch (e) {
        hint.textContent = status(e);
      }
    };
    notes.onchange = () =>
      preview(selected, usesPhoto(selected) ? candidate : null);
    function formats(pic, choose = true) {
      if (
        candidate &&
        candidate !== pic &&
        candidate !== media &&
        !localPhotos.has(candidate)
      )
        pictures.delete(candidate);
      candidate = pic;
      keep.hidden = !localPhotos.has(pic);
      $("#formats").replaceChildren();
      for (const [k, label] of [
        ["original", "原幅"],
        ["mount", "留白"],
      ]) {
        const b = document.createElement("button");
        b.dataset.key = k;
        b.textContent = label;
        b.onclick = () => preview(k, pic);
        $("#formats").append(b);
      }
      if (choose) preview(photoKey(selected) ? selected : "original", pic);
      else highlight(selected);
    }
    keep.onclick = async () => {
      keep.disabled = true;
      try {
        const pic = candidate,
          id = await uploadPhoto(pic);
        if (candidate === id) formats(id, false);
        hint.textContent = "已保存为私人模板";
        history();
      } catch (e) {
        hint.textContent = status(e);
      } finally {
        keep.disabled = false;
      }
    };
    let historyId = 0;
    async function history(offset = 0) {
      const token = ++historyId;
      $("#more").disabled = true;
      try {
        const data = await (
          await request("/media?photos=1&offset=" + offset)
        ).json();
        if (token !== historyId) return;
        if (!offset) $("#history").replaceChildren();
        for (const r of data.items) {
          const b = tile("", base + "/media/" + r.id + "?thumb=1", () =>
            formats(r.id),
          );
          b.setAttribute(
            "aria-label",
            "选择图片 " + new Date(r.created_at).toLocaleDateString(),
          );
          const div = document.createElement("div"),
            remove = document.createElement("button");
          remove.textContent = "永久删除";
          remove.onclick = async () => {
            if (!(await eraseStudyImage("media", r.id))) return;
            pictures.delete(r.id);
            if (candidate === r.id) {
              candidate = null;
              $("#formats").replaceChildren();
            }
            if (media === r.id) {
              media = null;
              hint.textContent = "素材已删除，当前成品仍可下载。";
            }
            history();
          };
          div.append(b, remove);
          $("#history").append(div);
        }
        $("#more").hidden = !data.more;
        $("#more").onclick = () => history(offset + data.items.length);
      } catch (e) {
        hint.textContent = status(e);
      } finally {
        if (token === historyId) $("#more").disabled = false;
      }
    }
    function photos() {
      tab("photos");
      history();
      if (candidate) formats(candidate, false);
    }
    for (const b of root.querySelectorAll(".upload"))
      b.onclick = () => $("#file").click();
    $("#file").onchange = async (e) => {
      const f = e.target.files[0];
      e.target.value = "";
      if (!f) return;
      if (
        !/^image\/(jpeg|webp|png)$/.test(f.type) ||
        f.size > 18 * 1024 * 1024
      ) {
        hint.textContent = "请选用 18 MB 内的 JPG、PNG 或 WebP。";
        return;
      }
      const uploads = root.querySelectorAll(".upload");
      for (const button of uploads) button.disabled = true;
      const token = requestId;
      hint.textContent = "正在处理图片…";
      const path = URL.createObjectURL(f);
      try {
        const image = new Image();
        image.src = path;
        await image.decode();
        if (!dialog.open || !sheet.open || token !== requestId) return;
        const ratio = Math.min(1, 2400 / Math.max(image.width, image.height));
        let source = image;
        if (ratio < 1) {
          source = document.createElement("canvas");
          source.width = Math.max(1, Math.round(image.width * ratio));
          source.height = Math.max(1, Math.round(image.height * ratio));
          const c = source.getContext("2d");
          c.fillStyle = "white";
          c.fillRect(0, 0, source.width, source.height);
          c.drawImage(image, 0, 0, source.width, source.height);
        }
        for (const previous of localPhotos.keys()) {
          if (previous !== media) {
            URL.revokeObjectURL(previous);
            localPhotos.delete(previous);
            pictures.delete(previous);
          }
        }
        localPhotos.set(path, ratio < 1 ? source : f);
        pictures.set(path, Promise.resolve(source));
        hint.textContent = "";
        if (!$("#editions").hidden) {
          candidate = path;
          selectClassic(
            ["frame", "free", "photo"].includes(selected) ? selected : "photo",
          );
        } else formats(path);
      } catch (e) {
        hint.textContent = status(e);
      } finally {
        if (!localPhotos.has(path)) {
          URL.revokeObjectURL(path);
          if (token !== requestId) hint.textContent = "";
        }
        for (const button of uploads) button.disabled = false;
      }
    };
    function legacy() {
      tab("legacy");
      if (!classic(selected)) selectClassic("letter");
      else if (selected === "free") {
        $("#extras").hidden = false;
        sheet.classList.add("expanded");
        loadPresets();
      }
    }
    $("#choose").onclick = () => {
      sheet.show();
      $("main").classList.add("choosing");
      if (classic(key)) legacy();
      else if (photoKey(key)) photos();
      else art();
      const selectedButton = sheet.querySelector(
        "section:not([hidden]) .tile[aria-pressed=true]",
      );
      selectedButton?.scrollIntoView({ block: "nearest", inline: "nearest" });
    };
    $("#photos").onclick = photos;
    $("#art").onclick = art;
    $("#legacy").onclick = legacy;
    $("#sheet .dismiss").onclick = () => sheet.close();
    $("#saved .dismiss").onclick = () => saved.close();
    sheet.onclose = () => {
      if (!sheet.open) {
        $("main").classList.remove("choosing");
        $("#choose").focus();
      }
    };
    saved.oncancel = (e) => {
      if (busy) e.preventDefault();
    };

    $("#gallery").onclick = async () => {
      saved.close();
      close();
      if (
        typeof window.go === "function" &&
        typeof window.refresh === "function"
      ) {
        await window.refresh();
        window.go("excerpt");
      } else if (window.parent !== window)
        window.parent.postMessage({ study: "excerpt" }, location.origin);
      else location.assign("/study#excerpt");
    };
    save.onclick = async () => {
      if (busy) return;
      busy = true;
      save.disabled = true;
      $("#choose").disabled = true;
      try {
        if (!url) {
          output = originalOnly
            ? await (await request("/media/" + old.data.output)).blob()
            : await encode(img);
          url = URL.createObjectURL(output);
        }
        const a = $("#saved a");
        a.href = url;
        a.download = "书摘." + (output.type === "image/png" ? "png" : "jpg");
        saved.showModal();
      } catch (e) {
        say(status(e));
      } finally {
        busy = false;
        save.disabled = false;
        $("#choose").disabled = false;
      }
    };
    collect.onclick = async () => {
      if (!proof || busy) return;
      busy = true;
      collect.disabled = true;
      $("#saved .dismiss").disabled = true;
      try {
        const fd = new FormData();
        const p = payload(key, localPhotos.has(media) ? null : media);
        p.data.localPhoto = localPhotos.has(media);
        fd.append("payload", JSON.stringify({ ...p, proof }));
        fd.append("finished", output, "print.jpg");
        revision = (await (await request("", fd)).json()).item;
        $("#saved strong").textContent = "已收藏至画廊";
        collect.hidden = true;
        $("#gallery").hidden = false;
        if (window.refresh) window.refresh().catch(() => {});
        else if (parent !== window)
          parent.postMessage({ refreshPrints: true }, location.origin);
      } catch (e) {
        saved.close();
        if (e.code === "proof_changed") {
          contexts.clear();

          await preview(key, media, status(e));
        } else say(status(e));
      } finally {
        busy = false;
        collect.disabled = false;
        $("#saved .dismiss").disabled = false;
      }
    };
    dialog.showModal();
    document.querySelector("#selection-menu")?.setAttribute("hidden", "");
    await preview(key, media);
  };
})();

async function eraseStudyImage(kind, id, version) {
  const label = kind === "media" ? "这张私人素材" : "这份书摘及其全部历史版本";
  if (
    !confirm("确定永久删除" + label + "？") ||
    !confirm("删除无法撤销。确认清理未被引用的文件？")
  )
    return false;
  try {
    const r = await fetch("/api/study/" + kind + "/" + id, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirm: id, version }),
    });
    const result = await r.json();
    if (r.ok) {
      if (result.retained) alert("其他作品仍在使用的文件已保留。");
      return true;
    }
    if (result.error === "cleanup_pending") {
      alert("云端文件清理失败，请到私人素材中重试。");
      return kind === "excerpt";
    }
    alert(
      result.error === "in_use"
        ? "相框、收藏或其他历史版本仍有引用，已保留。"
        : "记录已变化，请刷新后重试。",
    );
  } catch {
    alert("删除状态未确认，请刷新后检查。");
  }
  return false;
}
