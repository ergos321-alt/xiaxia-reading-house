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
      '<link rel="stylesheet" href="/static/css/prints.css?v=4">' +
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
      '<section id="custom" hidden><input id="file" type="file" hidden accept="image/png,image/jpeg,image/webp"><button class="upload">＋　从相册选图</button><div class="grid" id="formats"></div><button id="keep" hidden>保存为私人模板</button><p>私人素材</p><div id="history" class="grid"></div><button id="more" hidden>查看更多</button></section>' +
      '<p id="hint" role="status"></p></dialog>' +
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
                Math.min(330, w),
                (h * (img.naturalWidth || img.width)) /
                  (img.naturalHeight || img.height),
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
      generation++;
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
    const engine = import("./compose.js?v=4");
    const context = (withNotes) => {
      if (!contexts.has(withNotes)) {
        const body = payload("home", null);
        body.data.style.notes = withNotes;
        contexts.set(
          withNotes,
          request("/print-context", body)
            .then((r) => r.json())
            .catch((e) => {
              contexts.delete(withNotes);
              throw e;
            }),
        );
      }
      return contexts.get(withNotes);
    };
    function picture(k, pic, small = false) {
      const thumb = small && !pic && !pictures.has(k);
      const name = photoKey(k) ? pic : thumb ? k + "-thumb" : k;
      if (!pictures.has(name)) {
        const image = new Image();
        image.src = photoKey(k)
          ? localPhotos.has(pic)
            ? pic
            : base + "/media/" + pic
          : "/study/prints/" + k + "?v=1" + (thumb ? "&thumb=1" : "");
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
    async function preview(k, pic, message = "") {
      const token = ++requestId;
      for (const [name, image] of pending) {
        if (name !== k && name !== pic && !name.endsWith("-thumb")) {
          pending.delete(name);
          pictures.delete(name);
          image.removeAttribute("src");
        }
      }
      save.disabled = true;
      proof = output = null;
      say("正在排版…");
      sheet.close();
      try {
        if (token > 1 && !pictures.has(pic || k)) {
          await new Promise((r) => requestAnimationFrame(r));
          if (token !== requestId || !dialog.open) return;
        }
        const original = photoKey(k) && !pic && old?.data.output;
        let next, metadata;
        if (original) {
          next = await picture(k, original);
        } else {
          const [{ render }, info, art] = await Promise.all([
            engine,
            context(k === "home" && noteAllowed()),
            picture(k, pic),
          ]);
          if (token !== requestId || !dialog.open) return;
          titles = Object.fromEntries(info.layouts);
          metadata = info;
          next = render(k, info, art);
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
        collect.hidden = originalOnly;
        $("#gallery").hidden = !originalOnly;
        $("#saved strong").textContent = "保存书摘";
        say(original ? "仅收藏了成品，更换图片请重新选图。" : message);
      } catch (e) {
        if (token === requestId) say(status(e));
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
    let generation = 0;
    const miniatures = new Map();
    let titles;
    async function fill(el, labels, pic) {
      const id = ++generation;
      const items = Object.keys(labels);
      // Reopening a complete picker should only change the selection ring.
      if (
        !pic &&
        items.every(
          (k, i) =>
            miniatures.has(k + String(k === "home" && noteAllowed())) &&
            el.children[i]?.querySelector("canvas") ===
              miniatures.get(k + String(k === "home" && noteAllowed())),
        )
      ) {
        items.forEach((k, i) =>
          el.children[i].setAttribute("aria-pressed", key === k),
        );
        return;
      }
      const buttons = items.map((k) => {
        const b = tile(
          labels[k],
          null,
          () => preview(k, pic),
          key === k && pic === media,
        );
        b.disabled = false;
        b.querySelector("i").textContent = "…";
        return b;
      });
      el.replaceChildren(...buttons);
      let index = 0;
      async function worker() {
        while (index < items.length && generation === id) {
          const i = index++,
            k = items[i],
            wrap = buttons[i].querySelector("i");
          try {
            const cacheKey = k + String(k === "home" && noteAllowed());
            if (!pic && miniatures.has(cacheKey)) {
              wrap.replaceChildren(miniatures.get(cacheKey));
              continue;
            }
            const [{ render }, info, art] = await Promise.all([
              engine,
              context(k === "home" && noteAllowed()),
              picture(k, pic, true),
            ]);
            if (generation !== id) return;
            const mini = render(k, info, art, 0.18);
            if (!pic) miniatures.set(cacheKey, mini);
            wrap.replaceChildren(mini);
            await new Promise((r) => requestAnimationFrame(r));
          } catch (e) {
            wrap.textContent = "点按重试";
            if (generation === id) hint.textContent = status(e);
          }
        }
      }
      await Promise.all([worker(), worker()]);
    }
    function art() {
      tab(false);
      if (titles) fill($("#list"), titles, null);
      else
        context(false)
          .then((info) => {
            titles = Object.fromEntries(info.layouts);
            if (!$("#illustrations").hidden && sheet.open)
              fill($("#list"), titles, null);
          })
          .catch((e) => (hint.textContent = status(e)));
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
      if (key === "home") preview(key, null);
      else art();
    };
    function formats(pic) {
      // Keep at most the selected photo and current candidate decoded.
      if (candidate && candidate !== pic && candidate !== media)
        pictures.delete(candidate);
      candidate = pic;
      keep.hidden = !localPhotos.has(pic);
      sheet.scrollTop = 0;
      hint.textContent = keep.hidden ? "" : "仅本次使用";
      return fill($("#formats"), { original: "原幅", mount: "留白" }, pic);
    }
    keep.onclick = async () => {
      const pic = candidate;
      keep.disabled = true;
      try {
        const fd = new FormData();
        fd.append("file", localPhotos.get(pic));
        fd.append("compact", "1");
        const r = await (await request("/media", fd)).json();
        if (candidate === pic) {
          if (media === pic) media = r.id;
          if (pictures.has(pic)) pictures.set(r.id, pictures.get(pic));
          formats(r.id);
          hint.textContent = "已保存为私人模板";
        }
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
              generation++;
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
        if (!dialog.open || !sheet.open) return;
        for (const previous of localPhotos.keys()) {
          if (previous !== media) {
            URL.revokeObjectURL(previous);
            localPhotos.delete(previous);
            pictures.delete(previous);
          }
        }
        const path = URL.createObjectURL(file);
        localPhotos.set(path, file);
        await formats(path);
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
    sheet.onclose = () => {
      if (!sheet.open) generation++;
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
          miniatures.clear();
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
