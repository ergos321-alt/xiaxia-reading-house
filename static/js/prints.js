// Both entry points open the same modal. Pre-v3 records retain their original editor.
(() => {
  const classic = window.studio;
  const colors = {
    tide: "#b9ccd6",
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
    if (old && !old.data.style?.print && !upgrade)
      return classic(source, book_id, old);
    const raw =
      lines ||
      old?.data.lines ||
      source.selected_text ||
      source.engine_locator?.text?.highlight ||
      "";
    const verse =
      /^[\p{Script=Han}，。、！？]+(?:\n[\p{Script=Han}，。、！？]+){2,5}$/u.test(
        raw,
      ) && raw.split("\n").every((l) => l.length <= 10);
    let key =
      old?.data.style?.print ||
      (verse ? "mist" : raw.length > 88 ? "orchard" : "tide");
    let media = old?.data.media || null,
      candidate = media,
      proof,
      url,
      requestId = 0,
      revision = old,
      cachedTiles,
      busy = false,
      picId = 0;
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
      '<link rel="stylesheet" href="/static/css/prints.css?v=3">' +
      '<main><header><button id="back" aria-label="返回">' +
      icon("M15 5 8 12l7 7") +
      "</button>书摘预览<span></span></header>" +
      '<div id="view"><button id="paper" aria-label="放大或还原"><img alt="书摘成品" hidden></button></div>' +
      '<div id="msg" role="status" hidden></div><footer><button id="save" disabled>' +
      icon("M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5") +
      '保存</button><i></i><button id="choose">' +
      icon("M4 6h13v15H4zM8 3h12v13M4 17l5-5 3 3 2-2 3 3") +
      "更换模板</button></footer></main>" +
      '<dialog id="sheet" aria-label="更换模板"><div class="head"><strong>更换模板</strong><button aria-label="收起" class="dismiss">' +
      icon("M6 6l12 12M6 18 18 6") +
      "</button></div>" +
      '<nav><button id="art">插画</button><button id="photos">我的图片</button><button id="legacy">经典版式</button></nav>' +
      '<section id="illustrations"><label><input type="checkbox" id="notes">灯下对读附同段感想</label><div id="list" class="grid"></div></section>' +
      '<section id="custom" hidden><input id="file" type="file" hidden accept="image/png,image/jpeg,image/webp"><button class="upload">＋　从相册选图</button><div class="grid" id="formats"></div><p>私人素材</p><div id="history" class="grid"></div><button id="more" hidden>查看更多</button></section>' +
      '<p id="hint" role="status"></p></dialog>' +
      '<dialog id="saved" aria-label="保存成功"><div class="head"><strong>已保存至书摘画廊</strong><button class="dismiss" aria-label="完成">' +
      icon("M6 6l12 12M6 18 18 6") +
      '</button></div><div class="actions"><a download="书摘.png">下载高清 PNG</a><button id="gallery">查看画廊</button></div></dialog>';
    // Isolate the studio from reader overrides and study furniture selectors.
    dialog.style.cssText =
      "position:fixed;inset:0;width:100vw;max-width:none;height:100dvh;max-height:none;margin:0;padding:0;border:0;border-radius:0;background:#b9ccd6;overflow:hidden;box-shadow:none";
    const $ = (s) => root.querySelector(s),
      img = $("#paper img"),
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
    const payload = (k, pic, menu = false) => ({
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
        media: photoKey(k) ? pic : null,
        style: { print: k, notes: (menu || k === "home") && noteAllowed() },
      },
    });
    function fit() {
      if (!img.naturalWidth) return;
      const box = $("#view"),
        w = box.clientWidth * 0.9,
        h = box.clientHeight - 36;
      $("#paper").style.width =
        ($("#paper").classList.contains("zoom")
          ? w
          : Math.min(
              w,
              Math.max(
                Math.min(330, w),
                (h * img.naturalWidth) / img.naturalHeight,
              ),
            )) + "px";
    }
    const observer = new ResizeObserver(fit);
    observer.observe($("#view"));
    function close() {
      if (!busy) dialog.close();
    }
    dialog.oncancel = (e) => {
      if (busy) e.preventDefault();
    };
    dialog.onclose = () => {
      controller.abort();
      observer.disconnect();
      if (url) URL.revokeObjectURL(url);
      dialog.remove();
    };
    $("#back").onclick = close;
    $("#paper").onclick = () => {
      $("#paper").classList.toggle("zoom");
      fit();
    };
    async function preview(k, pic, message = "") {
      const token = ++requestId;
      save.disabled = true;
      proof = null;
      say("正在排版…");
      sheet.close();
      try {
        const sent = payload(k, pic);
        const r = await request("/preview", sent),
          blob = await r.blob();
        if (token !== requestId || !dialog.open) return;
        const next = URL.createObjectURL(blob);
        if (url) URL.revokeObjectURL(url);
        img.src = url = next;
        await img.decode();
        if (!dialog.open || token !== requestId) return;
        proof = r.headers.get("X-Proof");
        key = k;
        media = pic;
        img.hidden = false;
        dialog.style.background = colors[key] || "#d7d4c9";
        $("#paper").classList.remove("zoom");
        fit();
        $("#view").scrollTop = 0;
        save.disabled = !proof;
        say(message);
      } catch (e) {
        say(status(e));
      }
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
        wrap.textContent = "选文过长";
        b.disabled = true;
      }
      b.append(wrap, label);
      b.onclick = action;
      return b;
    }
    function fill(el, items, pic) {
      el.replaceChildren(
        ...items.map((t) =>
          tile(
            t.title,
            t.image ? "data:image/jpeg;base64," + t.image : null,
            () => preview(t.key, pic),
            key === t.key && (!pic || pic === media),
          ),
        ),
      );
    }
    let generation = 0;
    async function art() {
      const token = ++generation;
      tab(false);
      try {
        if (!cachedTiles) {
          $("#list").replaceChildren();
          hint.textContent = "正在用选文试排…";
          const r = await request(
            "/preview?picker=art",
            payload("tide", null, true),
          );
          const result = await r.json();
          if (token !== generation) return;
          cachedTiles = result.items;
        }
        hint.textContent = "";
        fill($("#list"), cachedTiles, null);
      } catch (e) {
        if (token === generation) hint.textContent = status(e);
      }
    }
    function tab(custom) {
      $("#art").setAttribute("aria-pressed", !custom);
      $("#photos").setAttribute("aria-pressed", custom);
      $("#illustrations").hidden = custom;
      $("#custom").hidden = !custom;
      sheet.scrollTop = 0;
      hint.textContent = "";
    }
    notes.onchange = () => {
      cachedTiles = null;
      art();
    };
    async function formats(pic) {
      const n = ++picId;
      candidate = pic;
      $("#formats").replaceChildren();
      sheet.scrollTop = 0;
      hint.textContent = "正在试排照片…";
      try {
        const r = await request(
          "/preview?picker=photos",
          payload("original", pic),
        );
        const data = await r.json();
        if (n !== picId) return;
        fill($("#formats"), data.items, pic);
        hint.textContent = "";
      } catch (e) {
        if (n === picId) hint.textContent = status(e);
      }
    }
    async function history(offset = 0) {
      $("#more").disabled = true;
      try {
        const data = await (
          await request("/media?photos=1&offset=" + offset)
        ).json();
        if (!offset) $("#history").replaceChildren();
        for (const r of data.items) {
          const b = tile("", base + "/media/" + r.id + "?thumb=1", () =>
            formats(r.id),
          );
          b.setAttribute(
            "aria-label",
            "选择图片 " + new Date(r.created_at).toLocaleDateString(),
          );
          $("#history").append(b);
        }
        $("#more").hidden = !data.more;
        $("#more").onclick = () => history(offset + data.items.length);
      } catch (e) {
        hint.textContent = status(e);
      } finally {
        $("#more").disabled = false;
      }
    }
    function photos() {
      ++generation;
      tab(true);
      history();
      if (candidate) formats(candidate);
    }
    $(".upload").onclick = () => $("#file").click();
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
      $(".upload").disabled = true;
      hint.textContent = "正在处理图片…";
      try {
        const fd = new FormData();
        let file = f;
        if (window.createImageBitmap) {
          const pic = await createImageBitmap(f);
          try {
            const ratio = Math.min(1, 2400 / Math.max(pic.width, pic.height));
            if (ratio < 1) {
              const c = document.createElement("canvas");
              c.width = Math.max(1, Math.round(pic.width * ratio));
              c.height = Math.max(1, Math.round(pic.height * ratio));
              c.getContext("2d").drawImage(pic, 0, 0, c.width, c.height);
              file =
                (await new Promise((done) =>
                  c.toBlob(done, "image/webp", 0.95),
                )) || f;
            }
          } finally {
            pic.close();
          }
        }
        fd.append("file", file);
        const r = await (await request("/media", fd)).json();
        history();
        await formats(r.id);
      } catch (e) {
        hint.textContent = status(e);
      } finally {
        $(".upload").disabled = false;
      }
    };
    $("#choose").onclick = () => {
      sheet.showModal();
      photoKey(key) ? photos() : art();
    };
    $("#photos").onclick = photos;
    $("#art").onclick = art;
    $("#legacy").onclick = () => {
      sheet.close();
      close();
      classic(source, book_id, old);
    };
    $("#sheet .dismiss").onclick = () => sheet.close();
    sheet.onclick = (e) => {
      if (e.target === sheet && e.clientY < sheet.getBoundingClientRect().top)
        sheet.close();
    };
    $("#saved .dismiss").onclick = () => saved.close();
    saved.onclose = close;
    $("#gallery").onclick = async () => {
      saved.close();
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
      if (!proof || busy) return;
      busy = true;
      save.disabled = true;
      $("#choose").disabled = true;
      say("正在保存…");
      try {
        const data = await (
          await request("", { ...payload(key, media), proof })
        ).json();
        revision = data.item;
        say("");
        const a = $("#saved a");
        a.href = url;
        a.download = (revision.data.title || "书摘") + ".png";
        saved.showModal();
        if (window.refresh) window.refresh().catch(() => {});
        else if (parent !== window)
          parent.postMessage({ refreshPrints: true }, location.origin);
      } catch (e) {
        if (e.code === "proof_changed") {
          cachedTiles = null;
          await preview(key, media, status(e));
        } else {
          say(status(e));
          save.disabled = e.code === "version_conflict";
        }
      } finally {
        busy = false;
        $("#choose").disabled = false;
      }
    };
    dialog.showModal();
    document.querySelector("#selection-menu")?.setAttribute("hidden", "");
    await preview(key, media);
  };
})();
