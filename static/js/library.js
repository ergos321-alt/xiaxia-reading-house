(() => {
  "use strict";

  const shelf = document.querySelector("#bookshelf");
  const empty = document.querySelector("#empty-shelf");
  const count = document.querySelector("#book-count");
  const fileInput = document.querySelector("#book-file");
  const uploadStatus = document.querySelector("#upload-status");
  const template = document.querySelector("#book-card-template");
  const editDialog = document.querySelector("#book-edit-dialog");
  const editForm = document.querySelector("#book-edit-form");
  const editId = document.querySelector("#edit-book-id");
  const editTitle = document.querySelector("#edit-book-title");
  const editAuthor = document.querySelector("#edit-book-author");
  const $ = (id) => document.getElementById(id);
  let all = [],
    meta = [],
    progress = [],
    notes = [];
  const info = (id) => meta.find((x) => x.book_id === id);
  const pos = (id) => progress.find((x) => x.id === id) || {};
  const status = (id) =>
    info(id)?.data.status ||
    (pos(id).user_completed_at ? "已读" : pos(id).last_read ? "在读" : "想读");
  function refresh() {
    let books = all.filter((b) => {
      const d = info(b.id)?.data || {};
      return (
        (!$("shelves").value ||
          (d.shelves || ["shared"]).includes($("shelves").value)) &&
        (!$("status").value || status(b.id) === $("status").value) &&
        [b.title, b.author, d.tags]
          .join(" ")
          .toLowerCase()
          .includes($("find").value.toLowerCase())
      );
    });
    books.sort((a, b) =>
      $("order").selectedIndex === 1
        ? a.title.localeCompare(b.title)
        : $("order").selectedIndex === 2
          ? progress.indexOf(pos(a.id)) - progress.indexOf(pos(b.id))
          : (info(a.id)?.data.rank || 0) - (info(b.id)?.data.rank || 0),
    );
    renderBooks(books);
  }
  let wall;
  if (!window.mountWall)
    for (const id of ["shelves", "status", "order", "find"])
      $(id).oninput = refresh;
  if (!window.mountWall)
    $("grid").onclick = () => document.body.classList.toggle("flat");
  const study = (kind) => {
    if (parent !== window) parent.postMessage({ study: kind }, location.origin);
    else location.href = "/study#" + kind;
  };
  if ($("wishes")) $("wishes").onclick = () => study("wish");
  function arrange(b) {
    const m = info(b.id),
      d = m?.data || {},
      box = $("arrange");
    box.innerHTML =
      '<form><h3></h3><label><input type="checkbox" value="shared">共同</label> <label><input type="checkbox" value="xiaxia">知夏</label> <label><input type="checkbox" value="user">张超</label><p>专题 / 分组 <input name="tags"></p><p>架上顺序 <input name="rank" type="number"></p><select name="state"><option>在读</option><option>想读</option><option>已读</option><option>搁置</option></select> <button>保存</button> <button type="button">邀请 / 夹便签</button> <button type="button">取消</button></form>';
    const form = box.firstChild;
    form.firstChild.textContent = b.title;
    const checks = [...form.querySelectorAll("[type=checkbox]")];
    checks.forEach(
      (c) => (c.checked = (d.shelves || ["shared"]).includes(c.value)),
    );
    form.tags.value = d.tags || "";
    form.rank.value = d.rank || 0;
    form.state.value = status(b.id);
    form.lastChild.onclick = () => box.close();
    form.querySelector("button[type=button]").onclick = () =>
      study("note/" + b.id);
    form.onsubmit = async (e) => {
      e.preventDefault();
      const shelves = checks.filter((c) => c.checked).map((c) => c.value);
      if (!shelves.length) return alert("至少选择一座书架");
      try {
        await api("/api/study", {
          method: "POST",
          body: JSON.stringify({
            ...m,
            kind: "shelf",
            book_id: b.id,
            data: {
              ...d,
              shelves,
              tags: form.tags.value,
              rank: +form.rank.value,
              status: form.state.value,
            },
          }),
        });
        box.close();
        loadBooks();
      } catch (err) {
        alert(err.message);
      }
    };
    box.showModal();
  }
  async function api(url, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body && !(options.body instanceof FormData))
      headers["Content-Type"] = "application/json";
    const response = await fetch(url, {
      credentials: "same-origin",
      ...options,
      headers,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const upstreamFailures = {
        502: {
          error: "import_worker_terminated",
          message:
            "导入进程被服务器终止，通常是可用内存或进程资源不足；本次书籍未完成导入",
        },
        503: {
          error: "import_resource_exhausted",
          message: "导入服务当前资源不足，请稍后重试",
        },
        504: {
          error: "epub_import_timeout",
          message: "导入超过服务器处理时间，本次书籍未完成导入",
        },
      };
      const isBookImport = url === "/api/books" && options.method === "POST";
      const diagnostic = data.error
        ? data
        : (isBookImport && upstreamFailures[response.status]) || data;
      const error = new Error(
        diagnostic.message ||
          diagnostic.error ||
          `请求失败 (${response.status})`,
      );
      error.data = diagnostic;
      error.code = diagnostic.error || "book_import_failed";
      throw error;
    }
    return data;
  }

  async function loadBooks() {
    if (wall) return wall.reload();
    shelf.setAttribute("aria-busy", "true");
    try {
      const data = await api("/api/books");
      all = data.books || [];
      try {
        meta = [];
        let result;
        do {
          result = await api("/api/study?kind=shelf&offset=" + meta.length);
          meta.push(...result.items);
        } while (result.more);
        progress = (await api("/api/study/progress")).books;
        notes = (await api("/api/study?kind=note&limit=100")).items.filter(
          (r) =>
            !r.archived &&
            r.book_id &&
            !(
              r.author === "xiaxia" &&
              JSON.parse(localStorage.getItem("study-paper") || "{}")
                .spoilers === "开启"
            ),
        );
      } catch {
        uploadStatus.textContent = "分组和共读进度暂不可用";
      }
      refresh();
    } catch (error) {
      shelf.innerHTML = `<p class="form-error">无法读取书架：${escapeHtml(error.message)}</p>`;
    } finally {
      shelf.removeAttribute("aria-busy");
    }
  }

  function renderBooks(books) {
    shelf.replaceChildren();
    count.textContent = books.length ? `${books.length} 本` : "";
    empty.hidden = books.length !== 0;

    books.forEach((book, index) => {
      const fragment = template.content.cloneNode(true);
      const card = fragment.querySelector(".book-card");
      const href = `/reader/${book.id}`;
      for (const link of fragment.querySelectorAll("a")) link.href = href;

      const cover = fragment.querySelector(".book-cover");
      const image = fragment.querySelector("img");
      if (book.cover_url) {
        image.addEventListener(
          "error",
          () => {
            image.hidden = true;
            cover.title = "原生封面读取失败";
          },
          { once: true },
        );
        image.alt = `${book.title}封面`;
        image.addEventListener("load", () => cover.classList.add("has-image"), {
          once: true,
        });
        image.src = book.cover_url;
      } else {
        cover.dataset.coverTone = String((index % 5) + 1);
        fragment.querySelector(".cover-placeholder").textContent =
          firstBookCharacter(book.title);
      }
      fragment.querySelector(".book-title").textContent = book.title;
      fragment.querySelector(".book-author").textContent =
        book.author || "未知作者";
      const readinessNote = fragment.querySelector(".book-readiness-note");
      const indexButton = fragment.querySelector(".text-index-button");
      const indexStatus = book.text_index_status || "ready";
      if (indexStatus === "pending" || indexStatus === "processing") {
        readinessNote.hidden = false;
        readinessNote.textContent = "夏夏正在整理这本书";
        indexButton.hidden = false;
        indexButton.disabled = indexStatus === "processing";
        indexButton.textContent =
          indexStatus === "processing" ? "正在整理" : "让夏夏整理";
      } else if (indexStatus === "failed") {
        readinessNote.hidden = false;
        readinessNote.textContent =
          "这本书可以阅读，但夏夏暂时还不能完整读取。";
        indexButton.hidden = false;
        indexButton.textContent = "重新整理";
      }
      indexButton.addEventListener("click", () =>
        buildTextIndex(book, indexButton),
      );
      const p = pos(book.id),
        line = fragment.querySelector(".book-progress");
      fragment.querySelector(".progress-track").remove();
      fragment.querySelector(".organize").onclick = () => arrange(book);
      const fmt = (n) => (n == null ? "未知" : n.toFixed(1) + "%");
      for (const [icon, val] of [
        ["🐱", p.ai_coverage],
        ["🐶", p.user_position],
      ]) {
        const button = document.createElement("button");
        button.innerHTML = icon + ' <progress max="100" value="0"></progress>';
        button.lastChild.value = val || 0;
        if (val == null) button.lastChild.style.opacity = 0.3;
        button.title =
          (icon === "🐱" ? "已完成章节覆盖 " : "当前位置 ") + fmt(val);
        button.onclick = () =>
          alert(
            [
              book.title + " · " + status(book.id),
              "🐱 " +
                (p.ai_chapter || "未知") +
                " " +
                (p.last_block_id || "") +
                " · 已完成章节字符覆盖 " +
                fmt(p.ai_coverage),
              "🐶 " +
                (p.user_chapter || "") +
                " " +
                (p.user_chapter ? p.position?.block_id || "" : "") +
                " · 出版物定位或章节起点 " +
                fmt(p.user_position),
              "🐱 章节起点 " +
                fmt(p.ai_position) +
                " · " +
                (p.xiaxia_completed_at ? "已完成" : "未确认完读"),
              "🐶 " + (p.user_completed_at ? "已完成" : "未确认完读"),
              "当前位置不表示已读覆盖率",
            ].join("\n"),
          );
        line.append(button);
      }
      fragment
        .querySelector(".edit-book-button")
        .addEventListener("click", () => openBookEditor(book));
      fragment
        .querySelector(".delete-book-button")
        .addEventListener("click", () => deleteBook(book));
      const slips = notes.filter((r) => r.book_id === book.id);
      if (slips.length) {
        const pin = document.createElement("button");
        pin.textContent = "便签 " + slips.length;
        pin.className = "clip";
        pin.onclick = () => alert(slips.map((r) => r.data.text).join("\n"));
        card.append(pin);
      }
      card.dataset.bookId = book.id;
      shelf.append(fragment);
    });
    const plus = document.createElement("button");
    plus.className = "add";
    plus.textContent = "＋";
    plus.title = "上传 EPUB 或 TXT";
    plus.onclick = () => fileInput.click();
    shelf.append(plus);
  }

  function firstBookCharacter(title) {
    const normalized = String(title || "书").trim();
    return Array.from(normalized)[0] || "书";
  }

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    uploadStatus.classList.remove("error");
    uploadStatus.textContent = `正在把《${file.name}》放上书架…`;
    fileInput.disabled = true;
    const body = new FormData();
    body.append("file", file);
    try {
      const result = await api("/api/books", { method: "POST", body });
      uploadStatus.textContent =
        result.book.text_index_status === "pending"
          ? `《${result.book.title}》已加入书架，可以立即阅读；夏夏的正文整理可稍后进行。`
          : `《${result.book.title}》已经放上书架。`;
      if (wall) {
        try {
          await wall.added(result.book);
        } catch (error) {
          uploadStatus.classList.add("error");
          uploadStatus.textContent =
            "原书已入库，归属或愿望关联未完成，请从已有藏书选取。";
        }
      }
      await loadBooks();
    } catch (error) {
      uploadStatus.classList.add("error");
      if (error.data?.error === "book_already_exists") {
        uploadStatus.textContent = `《${error.data.title}》已经在书架上。`;
        if (wall) await wall.existing(error.data.book_id);
      } else {
        uploadStatus.textContent = `导入失败：${error.message}`;
      }
    } finally {
      fileInput.value = "";
      fileInput.disabled = false;
    }
  });

  async function buildTextIndex(book, button) {
    button.disabled = true;
    button.textContent = "正在整理";
    uploadStatus.classList.remove("error");
    uploadStatus.textContent = `夏夏正在整理《${book.title}》；书仍然可以正常打开。`;
    try {
      await api(`/api/books/${book.id}/text-index`, { method: "POST" });
      uploadStatus.textContent = `《${book.title}》已经整理好，夏夏可以按章节读取了。`;
    } catch (error) {
      uploadStatus.classList.add("error");
      uploadStatus.textContent = `《${book.title}》仍可阅读；${error.message}`;
    } finally {
      await loadBooks();
    }
  }

  function openBookEditor(book) {
    editId.value = book.id;
    editTitle.value = book.title || "";
    editAuthor.value = book.author || "未知作者";
    editDialog.showModal();
    setTimeout(() => editTitle.focus(), 0);
  }

  async function deleteBook(book) {
    const warning = `确定永久删除《${book.title}》吗？\n\n这会删除章节、双方阅读进度、所有批注、Thought、回复，以及私有 Storage 中的原书、封面和正文图片。此操作不提供书籍级撤销。`;
    if (!window.confirm(warning)) return;
    uploadStatus.classList.remove("error");
    uploadStatus.textContent = `正在删除《${book.title}》及其私有资源…`;
    try {
      await api(`/api/books/${book.id}`, { method: "DELETE" });
      uploadStatus.textContent = `《${book.title}》已从书架与私有存储中删除。`;
      await loadBooks();
    } catch (error) {
      uploadStatus.classList.add("error");
      uploadStatus.textContent = `删除失败：${error.message}`;
    }
  }

  editForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const title = editTitle.value.trim();
    const author = editAuthor.value.trim();
    if (!title || !author) return;
    const submit = editForm.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      await api(`/api/books/${editId.value}`, {
        method: "PATCH",
        body: JSON.stringify({ title, author }),
      });
      editDialog.close();
      await loadBooks();
    } catch (error) {
      uploadStatus.classList.add("error");
      uploadStatus.textContent = `书籍信息保存失败：${error.message}`;
    } finally {
      submit.disabled = false;
    }
  });

  for (const button of document.querySelectorAll("[data-close-book-edit]")) {
    button.addEventListener("click", () => editDialog.close());
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));
  }

  function escapeHtml(value) {
    const node = document.createElement("span");
    node.textContent = value;
    return node.innerHTML;
  }

  if (window.mountWall)
    wall = window.mountWall({
      api,
      openBookEditor,
      deleteBook,
      buildTextIndex,
      study,
      fileInput,
      uploadStatus,
    });
  loadBooks();
})();
