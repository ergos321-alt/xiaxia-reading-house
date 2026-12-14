window.studio = async function (source, book_id, old) {
  const dialog = document.createElement("dialog");
  dialog.className = "studio atelier";
  dialog.innerHTML = `<header><button type="button" aria-label="关闭">‹</button>书摘工作室<button type="button" class="advanced">高级设置 ▾</button></header>
  <div class="proof"><img alt="书摘预览" tabindex="0" role="button" aria-label="切换原图大小"></div>
  <form><div class="bar"><strong>模板</strong><button type="button" id="variant"></button></div>
  <div class="families"></div><div class="bar colors">背景<input type="file" hidden accept="image/png,image/jpeg,image/webp"><button type="button" class="pick">选择照片  ›</button></div>
  <p role="status"></p><aside hidden><button type="button" id="classic">自由排版</button><label><input type="checkbox" id="include"> 双人版附同段感想</label><section></section><button type="button" id="preset">存为模板</button></aside>
  <footer><button disabled>存到画廊</button><a download="共读小屋.png">导出高清 PNG</a></footer></form>`;
  document.body.append(dialog);
  dialog.showModal();
  const form = dialog.querySelector("form"),
    img = dialog.querySelector("img"),
    msg = dialog.querySelector("p"),
    url = dialog.querySelector("a"),
    fields = {},
    file = form.querySelector("input"),
    id = old?.id || crypto.randomUUID();
  let temporary,
    media = old?.data.media || null,
    timer,
    seq = 0;
  dialog.querySelector("header button").onclick = () => dialog.close();
  dialog.onclose = () => {
    clearTimeout(timer);
    URL.revokeObjectURL(img.src);
    dialog.remove();
  };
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
    form.querySelector("section").append(l);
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
  for (const [k, n] of [
    ["title", "书名"],
    ["author", "作者"],
    ["date", "日期"],
    ["notes", "附同段笔记"],
  ])
    input(k, n, k !== "notes", null, "checkbox");
  if (
    JSON.parse(localStorage.getItem("study-paper") || "{}").spoilers === "开启"
  ) {
    fields.notes.checked = false;
    fields.notes.disabled = true;
  }
  const $ = (sel) => dialog.querySelector(sel);
  const prints = document.createElement("button");
  prints.type = "button";
  prints.textContent = "插画版式";
  $(".bar").append(prints);
  prints.onclick = () => {
    dialog.close();
    window.studio(source, book_id, old, old?.data.lines, true);
  };
  const advanced = $("aside"),
    include = $("#include"),
    save = $("footer button");
  let edition = old ? old.data.style?.edition || "" : "letter",
    tint = old?.data.style?.tint || "";
  const day =
    old?.data.style?.day || new Intl.DateTimeFormat("sv-SE").format(new Date());
  include.disabled = fields.notes.disabled;
  include.checked = !include.disabled && (old?.data.style?.notes ?? true);
  $(".advanced").onclick = () => (advanced.hidden = !advanced.hidden);
  img.onclick = () => img.classList.toggle("zoom");
  img.onkeydown = (e) => {
    if (e.key === "Enter") img.click();
  };
  $(".pick").onclick = () => file.click();
  const families = [
    ["古典书笺", "letter", "thread", "藏书笺", "线装"],
    ["文艺日历", "calendar", "almanac", "岁时", "月相"],
    ["摄影书摘", "photo", "frame", "天光", "留影"],
    ["双人共读", "pair", "duet", "两封短札", "对页"],
    ["极简书摘", "minimal", "type", "句读", "巨字"],
  ];
  const family = () => families.find((f) => f.includes(edition));
  for (const f of families) {
    const b = document.createElement("button");
    b.type = "button";
    b.innerHTML = '<img src="/study/editions/' + f[1] + '.png" alt="">' + f[0];
    b.onclick = () => {
      edition = edition === f[1] ? f[2] : f[1];
      preview();
    };
    $(".families").append(b);
  }
  $("#variant").onclick = () => {
    const f = family() || families[0];
    edition = edition === f[1] ? f[2] : f[1];
    preview();
  };
  $("#classic").onclick = () => {
    edition = "";
    preview();
  };
  for (const [color, label] of [
    ["", "原纸"],
    ["#e0e7da", "苔绿"],
    ["#f0dfdc", "浅玫瑰"],
    ["#d7dfe0", "灰蓝"],
  ]) {
    const b = document.createElement("button");
    b.type = "button";
    b.title = label;
    b.style.background = color || "#ede4ce";
    b.dataset.tint = color;
    b.onclick = () => {
      tint = color;
      preview();
    };
    $(".pick").before(b);
  }
  const style = () =>
    edition
      ? { edition, tint, day, notes: !include.disabled && include.checked }
      : Object.fromEntries(
          Object.entries(fields).map(([k, f]) => [
            k,
            f.type === "checkbox" ? f.checked : f.value,
          ]),
        );
  const payload = () => ({
    ...old,
    kind: "excerpt",
    id,
    book_id,
    data: { ...old?.data, source, style: style(), media },
  });
  async function request(path, body) {
    if (temporary && (path === "/preview" || body.kind === "excerpt")) {
      const fd = new FormData();
      fd.append("payload", JSON.stringify(body));
      fd.append("temporary", temporary);
      body = fd;
    }
    const r = await fetch("/api/study" + path, {
      method: "POST",
      headers:
        body instanceof FormData ? {} : { "Content-Type": "application/json" },
      body: body instanceof FormData ? body : JSON.stringify(body),
    });
    if (!r.ok) throw Error((await r.json()).error || "无法排版");
    return r;
  }
  async function preview() {
    clearTimeout(timer);
    const n = ++seq;
    const f = family(),
      idx = f?.indexOf(edition);
    $("#variant").textContent = f
      ? f[idx + 2] + "  ·  换版 " + idx + "/2"
      : "自由排版 · 恢复";
    Array.from($(".families").children).forEach((b, i) =>
      b.setAttribute("aria-pressed", f === families[i]),
    );
    for (const b of dialog.querySelectorAll("[data-tint]")) {
      b.disabled = !edition || ["photo", "type"].includes(edition);
      b.setAttribute("aria-pressed", b.dataset.tint === tint);
    }
    $("section").hidden = !!edition;
    save.disabled = true;
    try {
      msg.textContent = "排版中…";
      url.removeAttribute("href");
      const r = await request("/preview", payload()),
        blob = await r.blob();
      if (n !== seq || !dialog.open) return;
      URL.revokeObjectURL(img.src);
      url.href = img.src = URL.createObjectURL(blob);
      await img.decode();
      if (n !== seq) return;
      save.disabled = false;
      msg.textContent =
        img.naturalWidth +
        " × " +
        img.naturalHeight +
        " · 点击放大" +
        (f === families[3] && include.disabled ? " · 防剧透已隐藏感想" : "");
    } catch (e) {
      if (n === seq) msg.textContent = e.message;
    }
  }
  form.oninput = (e) => {
    if (e.target !== file) {
      seq++;
      save.disabled = true;
      url.removeAttribute("href");
      clearTimeout(timer);
      timer = setTimeout(preview, 260);
    }
  };
  file.onchange = async () => {
    try {
      if (!file.files.length) return;
      seq++;
      save.disabled = true;
      url.removeAttribute("href");
      temporary = file.files[0];
      media = null;
      msg.textContent = "仅作临时排版，未存入素材库";
      if (edition && !["photo", "frame"].includes(edition)) edition = "photo";
      preview();
    } catch (e) {
      save.disabled = !url.hasAttribute("href");
      msg.textContent = e.message;
    }
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      save.disabled = true;
      await request("", payload());
      dialog.close();
      if (window.refresh) {
        await window.refresh();
        window.go("excerpt");
      } else alert("已保存至书摘画廊");
    } catch (e) {
      save.disabled = !url.hasAttribute("href");
      msg.textContent = e.message;
    }
  };
  $("#preset").onclick = async () => {
    const title = prompt("模板名称");
    if (title && temporary) {
      const fd = new FormData();
      fd.append("file", temporary);
      fd.append("compact", "1");
      media = (await (await request("/media", fd)).json()).id;
      temporary = null;
    }
    if (title)
      await request("", {
        kind: "template",
        data: { title, style: style(), media },
      });
  };
  preview();
  const templates = await (await fetch("/api/study?kind=template")).json();
  for (const r of templates.items.filter((x) => !x.archived)) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = r.data.title;
    b.onclick = () => {
      for (const [k, v] of Object.entries(r.data.style || {})) {
        const f = fields[k];
        if (f) f[f.type === "checkbox" ? "checked" : "value"] = v;
      }
      edition = r.data.style?.edition || "";
      tint = r.data.style?.tint || "";
      include.checked = !include.disabled && !!r.data.style?.notes;
      if (fields.notes.disabled) fields.notes.checked = false;
      temporary = null;
      media = r.data.media;
      preview();
    };
    advanced.append(b);
  }
};
