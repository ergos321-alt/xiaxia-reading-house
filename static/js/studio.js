window.studio = async function (source, book_id, old) {
  const dialog = document.createElement("dialog");
  dialog.className = "studio";
  dialog.innerHTML =
    '<div><img alt="书摘预览"><p role="status"></p></div><form><button type="button" style="float:right">×</button><h2>制作书摘</h2><section></section><input type="file" accept="image/png,image/jpeg,image/webp"><footer><button>保存到画廊</button> <a download="共读小屋.png">高清 PNG</a> <button type="button">存为模板</button></footer></form>';
  document.body.append(dialog);
  dialog.showModal();
  const form = dialog.querySelector("form"),
    img = dialog.querySelector("img"),
    msg = dialog.querySelector("p"),
    url = dialog.querySelector("a"),
    fields = {},
    file = form.querySelector("input"),
    id = old?.id || crypto.randomUUID();
  let media = old?.data.media || null,
    timer,
    seq = 0;
  form.querySelector("button").onclick = () => dialog.close();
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
  const style = () =>
    Object.fromEntries(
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
    data: { source, style: style(), media },
  });
  async function request(path, body) {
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
    const n = ++seq;
    try {
      msg.textContent = "排版中…";
      url.removeAttribute("href");
      const r = await request("/preview", payload()),
        blob = await r.blob();
      if (n !== seq || !dialog.open) return;
      URL.revokeObjectURL(img.src);
      url.href = img.src = URL.createObjectURL(blob);
      msg.textContent = "长文自动增高 · 1440 px";
    } catch (e) {
      msg.textContent = e.message;
    }
  }
  form.oninput = (e) => {
    if (e.target !== file) {
      clearTimeout(timer);
      timer = setTimeout(preview, 260);
    }
  };
  file.onchange = async () => {
    try {
      const fd = new FormData();
      fd.append("file", file.files[0]);
      media = (await (await request("/media", fd)).json()).id;
      preview();
    } catch (e) {
      msg.textContent = e.message;
    }
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      await request("", payload());
      dialog.close();
      if (window.refresh) {
        await window.refresh();
        window.go("excerpt");
      } else alert("已保存至书摘画廊");
    } catch (e) {
      msg.textContent = e.message;
    }
  };
  form.querySelector("footer button:last-child").onclick = async () => {
    const title = prompt("模板名称");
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
      media = r.data.media;
      preview();
    };
    form.append(b);
  }
};
