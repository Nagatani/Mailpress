#!/usr/bin/env node
/**
 * Mailpress Local Admin App (Zero-dependency Node.js server)
 *
 * Usage:
 *   npm run admin
 *   MAILPRESS_URL=https://your-blog.example.com API_TOKEN=your-token npm run admin
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const HOST = "127.0.0.1";
const PORT = Number(process.env.ADMIN_PORT || 8788);

function loadDevVars() {
  const vars = {};
  const filePath = path.resolve(process.cwd(), ".dev.vars");
  if (!fs.existsSync(filePath)) return vars;
  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (key) vars[key] = val;
  }
  return vars;
}

const devVars = loadDevVars();
const DEFAULT_TARGET_URL = (
  process.env.MAILPRESS_URL ||
  devVars.MAILPRESS_URL ||
  ""
).replace(/\/+$/, "");
const DEFAULT_API_TOKEN = process.env.API_TOKEN || devVars.API_TOKEN || "";

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}

async function handleProxy(req, res, pathname, search) {
  const headerUrl = String(req.headers["x-mailpress-url"] || "")
    .trim()
    .replace(/\/+$/, "");
  const headerToken = String(req.headers["x-mailpress-token"] || "").trim();

  const targetBase = headerUrl || DEFAULT_TARGET_URL;
  const token = headerToken || DEFAULT_API_TOKEN;

  if (!targetBase) {
    return sendJson(res, 400, {
      error: "接続先 URL（例: https://blog.example.com）を入力してください。",
    });
  }
  if (!/^https?:\/\/[^/\s]+/i.test(targetBase)) {
    return sendJson(res, 400, {
      error: "接続先 URL は http:// または https:// で始まる必要があります。",
    });
  }
  if (!token) {
    return sendJson(res, 400, {
      error: "API_TOKEN を入力してください。",
    });
  }

  const upstreamPath = pathname.replace(/^\/proxy/, "");
  const upstreamUrl = `${targetBase}${upstreamPath}${search}`;

  const headers = {
    Authorization: `Bearer ${token}`,
  };

  let body;
  if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "DELETE") {
    body = await readRequestBody(req);
    headers["Content-Type"] = "application/json";
  }

  try {
    const upstreamRes = await fetch(upstreamUrl, {
      method: req.method,
      headers,
      body,
    });
    const text = await upstreamRes.text();
    res.writeHead(upstreamRes.status, {
      "Content-Type":
        upstreamRes.headers.get("content-type") ||
        "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(text);
  } catch (err) {
    sendJson(res, 502, {
      error: `接続先へのリクエストに失敗しました: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
}

const ADMIN_HTML = `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Mailpress Local Admin</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #ffffff;
      --surface: #f6f7f9;
      --surface-hover: #eceff3;
      --text: #1c1e21;
      --muted: #5c6370;
      --border: #dfe3e8;
      --accent: #0f62fe;
      --accent-hover: #0043ce;
      --danger: #da1e28;
      --danger-hover: #a2191f;
      --code-bg: #f1f3f5;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #111315;
        --surface: #1a1d21;
        --surface-hover: #23282e;
        --text: #e6e8eb;
        --muted: #9aa1ac;
        --border: #2a2f36;
        --accent: #6ea8fe;
        --accent-hover: #9ec5fe;
        --danger: #ff6b6b;
        --danger-hover: #fa5252;
        --code-bg: #1f242a;
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Hiragino Sans", "Yu Gothic UI", sans-serif;
      height: 100dvh;
      display: flex;
      flex-direction: column;
    }
    header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.75rem;
      padding: 0.75rem 1rem;
      border-bottom: 1px solid var(--border);
      background: var(--surface);
    }
    header h1 {
      margin: 0;
      font-size: 1rem;
      font-weight: 700;
      margin-right: 0.5rem;
    }
    .conn-form {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
      flex: 1;
    }
    input, textarea, button {
      font: inherit;
      color: inherit;
    }
    input[type="url"],
    input[type="password"],
    input[type="text"],
    input[type="search"] {
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 0.4rem 0.65rem;
      font-size: 0.875rem;
    }
    .conn-form input[type="url"] { min-width: 240px; flex: 1; max-width: 340px; }
    .conn-form input[type="password"] { min-width: 180px; max-width: 240px; }
    button {
      border: 1px solid var(--border);
      background: var(--bg);
      border-radius: 6px;
      padding: 0.42rem 0.85rem;
      font-size: 0.875rem;
      cursor: pointer;
      font-weight: 500;
    }
    button:hover { background: var(--surface-hover); }
    button.primary {
      background: var(--accent);
      border-color: var(--accent);
      color: #ffffff;
    }
    button.primary:hover { background: var(--accent-hover); border-color: var(--accent-hover); }
    button.danger {
      color: var(--danger);
      border-color: var(--danger);
    }
    button.danger:hover {
      background: var(--danger);
      color: #ffffff;
    }
    button:disabled { opacity: 0.5; cursor: not-allowed; }
    .workspace {
      display: grid;
      grid-template-columns: 300px 1fr;
      flex: 1;
      min-height: 0;
    }
    .sidebar {
      border-right: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      min-height: 0;
      background: var(--surface);
    }
    .sidebar-tools {
      padding: 0.75rem;
      display: flex;
      gap: 0.5rem;
      border-bottom: 1px solid var(--border);
    }
    .sidebar-tools input { flex: 1; min-width: 0; }
    .post-list {
      list-style: none;
      margin: 0;
      padding: 0.5rem;
      overflow-y: auto;
      flex: 1;
    }
    .post-item {
      padding: 0.65rem 0.75rem;
      border-radius: 6px;
      cursor: pointer;
      margin-bottom: 0.25rem;
      border: 1px solid transparent;
    }
    .post-item:hover { background: var(--surface-hover); }
    .post-item.active {
      background: var(--bg);
      border-color: var(--accent);
    }
    .post-item-title {
      font-size: 0.9rem;
      font-weight: 600;
      margin: 0 0 0.2rem;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .post-item-meta {
      font-size: 0.75rem;
      color: var(--muted);
      display: flex;
      justify-content: space-between;
      gap: 0.5rem;
    }
    .editor-pane {
      display: flex;
      flex-direction: column;
      padding: 1rem 1.25rem;
      min-height: 0;
      overflow-y: auto;
      gap: 0.75rem;
    }
    .editor-header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }
    .editor-actions {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .field-row {
      display: flex;
      gap: 0.75rem;
      flex-wrap: wrap;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      flex: 1;
      min-width: 200px;
    }
    .field label {
      font-size: 0.78rem;
      color: var(--muted);
      font-weight: 600;
    }
    .body-area {
      flex: 1;
      display: flex;
      flex-direction: column;
      min-height: 320px;
    }
    textarea#bodyInput {
      flex: 1;
      width: 100%;
      resize: none;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 0.85rem;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 0.9rem;
      line-height: 1.65;
    }
    .status-bar {
      padding: 0.45rem 1rem;
      font-size: 0.82rem;
      border-top: 1px solid var(--border);
      background: var(--surface);
      color: var(--muted);
      display: flex;
      justify-content: space-between;
      gap: 1rem;
    }
    .status-bar.error { color: var(--danger); }
    .link-btn {
      font-size: 0.85rem;
      color: var(--accent);
      text-decoration: none;
      padding: 0.3rem 0.5rem;
    }
    .link-btn:hover { text-decoration: underline; }
    dialog {
      background: var(--bg);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 1.25rem;
      max-width: 420px;
      width: calc(100% - 2rem);
    }
    dialog::backdrop { background: rgba(0, 0, 0, 0.5); }
    .dialog-actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
      margin-top: 1rem;
    }
    @media (max-width: 760px) {
      .workspace { grid-template-columns: 1fr; grid-template-rows: 220px 1fr; }
      .sidebar { border-right: none; border-bottom: 1px solid var(--border); }
    }
  </style>
</head>
<body>
  <header>
    <h1>Mailpress Admin</h1>
    <form class="conn-form" id="connForm">
      <input type="url" id="siteUrl" placeholder="https://blog.yourdomain.com" aria-label="ブログURL" required />
      <input type="password" id="apiToken" placeholder="API_TOKEN" aria-label="APIトークン" />
      <button type="submit" class="primary">読み込み</button>
    </form>
  </header>

  <div class="workspace">
    <aside class="sidebar">
      <div class="sidebar-tools">
        <input type="search" id="searchInput" placeholder="タイトル・slug検索..." aria-label="記事を検索" />
        <button type="button" id="newPostBtn">新規</button>
      </div>
      <ul class="post-list" id="postList"></ul>
    </aside>

    <main class="editor-pane">
      <div class="editor-header">
        <strong id="modeLabel">新規記事作成</strong>
        <div class="editor-actions">
          <a id="openPostLink" class="link-btn" href="#" target="_blank" rel="noopener noreferrer" hidden>公開ページを開く ↗</a>
          <button type="button" id="deleteBtn" class="danger" hidden>削除</button>
          <button type="button" id="saveBtn" class="primary">作成</button>
        </div>
      </div>

      <div class="field-row">
        <div class="field" style="flex: 2;">
          <label for="titleInput">タイトル</label>
          <input type="text" id="titleInput" placeholder="記事タイトル" />
        </div>
        <div class="field" style="flex: 1;">
          <label for="slugInput">スラッグ（新規時のみ任意指定）</label>
          <input type="text" id="slugInput" placeholder="自動生成" />
        </div>
      </div>

      <div class="field body-area">
        <label for="bodyInput">本文（Markdown）</label>
        <textarea id="bodyInput" placeholder="# 見出し&#10;&#10;Markdownで本文を入力..."></textarea>
      </div>
    </main>
  </div>

  <footer class="status-bar" id="statusBar">
    <span id="statusText">接続先URLとAPI_TOKENを入力して「読み込み」を押してください。</span>
    <span id="postCount">0 件</span>
  </footer>

  <dialog id="deleteDialog">
    <h2 style="margin:0 0 0.5rem; font-size:1.05rem;">記事を削除しますか？</h2>
    <p id="deleteDialogText" style="margin:0; font-size:0.9rem; color:var(--muted);"></p>
    <div class="dialog-actions">
      <button type="button" id="cancelDeleteBtn">キャンセル</button>
      <button type="button" id="confirmDeleteBtn" class="danger">削除する</button>
    </div>
  </dialog>

  <script>
    const state = {
      posts: [],
      selectedSlug: null,
      hasServerToken: false,
    };

    const els = {
      connForm: document.getElementById("connForm"),
      siteUrl: document.getElementById("siteUrl"),
      apiToken: document.getElementById("apiToken"),
      searchInput: document.getElementById("searchInput"),
      newPostBtn: document.getElementById("newPostBtn"),
      postList: document.getElementById("postList"),
      modeLabel: document.getElementById("modeLabel"),
      openPostLink: document.getElementById("openPostLink"),
      deleteBtn: document.getElementById("deleteBtn"),
      saveBtn: document.getElementById("saveBtn"),
      titleInput: document.getElementById("titleInput"),
      slugInput: document.getElementById("slugInput"),
      bodyInput: document.getElementById("bodyInput"),
      statusBar: document.getElementById("statusBar"),
      statusText: document.getElementById("statusText"),
      postCount: document.getElementById("postCount"),
      deleteDialog: document.getElementById("deleteDialog"),
      deleteDialogText: document.getElementById("deleteDialogText"),
      cancelDeleteBtn: document.getElementById("cancelDeleteBtn"),
      confirmDeleteBtn: document.getElementById("confirmDeleteBtn"),
    };

    function setStatus(message, isError = false) {
      els.statusText.textContent = message;
      els.statusBar.classList.toggle("error", isError);
    }

    function getProxyHeaders() {
      const headers = {};
      const url = els.siteUrl.value.trim();
      const token = els.apiToken.value.trim();
      if (url) headers["X-Mailpress-Url"] = url;
      if (token) headers["X-Mailpress-Token"] = token;
      return headers;
    }

    async function apiRequest(path, options = {}) {
      const res = await fetch("/proxy" + path, {
        ...options,
        headers: {
          ...getProxyHeaders(),
          ...(options.headers || {}),
        },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "HTTP " + res.status);
      }
      return data;
    }

    function formatDate(iso) {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return iso;
      return d.toLocaleString("ja-JP", { hour12: false });
    }

    function renderList() {
      const q = els.searchInput.value.trim().toLowerCase();
      const filtered = state.posts.filter((p) => {
        if (!q) return true;
        return (
          p.title.toLowerCase().includes(q) ||
          p.slug.toLowerCase().includes(q)
        );
      });

      els.postCount.textContent = filtered.length + " 件";
      els.postList.replaceChildren();

      for (const post of filtered) {
        const li = document.createElement("li");
        li.className = "post-item" + (post.slug === state.selectedSlug ? " active" : "");

        const titleEl = document.createElement("div");
        titleEl.className = "post-item-title";
        titleEl.textContent = post.title;

        const metaEl = document.createElement("div");
        metaEl.className = "post-item-meta";
        const dateSpan = document.createElement("span");
        dateSpan.textContent = formatDate(post.created_at);
        const srcSpan = document.createElement("span");
        srcSpan.textContent = post.source;
        metaEl.append(dateSpan, srcSpan);

        li.append(titleEl, metaEl);
        li.addEventListener("click", () => selectPost(post.slug));
        els.postList.appendChild(li);
      }
    }

    function setNewMode() {
      state.selectedSlug = null;
      els.modeLabel.textContent = "新規記事作成";
      els.saveBtn.textContent = "作成";
      els.deleteBtn.hidden = true;
      els.openPostLink.hidden = true;
      els.titleInput.value = "";
      els.slugInput.value = "";
      els.slugInput.disabled = false;
      els.bodyInput.value = "";
      renderList();
    }

    function selectPost(slug) {
      const post = state.posts.find((p) => p.slug === slug);
      if (!post) return;
      state.selectedSlug = slug;
      els.modeLabel.textContent = "記事を編集: " + slug;
      els.saveBtn.textContent = "更新を保存";
      els.deleteBtn.hidden = false;
      const baseUrl = els.siteUrl.value.trim().replace(/\\/+$/, "");
      if (baseUrl) {
        els.openPostLink.href = baseUrl + "/posts/" + encodeURIComponent(slug);
        els.openPostLink.hidden = false;
      }
      els.titleInput.value = post.title;
      els.slugInput.value = post.slug;
      els.slugInput.disabled = true;
      els.bodyInput.value = post.body_md;
      renderList();
    }

    async function loadPosts() {
      const url = els.siteUrl.value.trim();
      if (url) sessionStorage.setItem("mailpress_url", url);
      const token = els.apiToken.value.trim();
      if (token) sessionStorage.setItem("mailpress_token", token);

      setStatus("記事一覧を読み込み中...");
      try {
        const data = await apiRequest("/api/posts?limit=200");
        state.posts = Array.isArray(data.posts) ? data.posts : [];
        renderList();
        if (state.selectedSlug && state.posts.some((p) => p.slug === state.selectedSlug)) {
          selectPost(state.selectedSlug);
        } else if (state.posts.length > 0 && !state.selectedSlug) {
          setStatus(state.posts.length + " 件の記事を読み込みました。");
        } else {
          setStatus("読み込み完了（記事はまだありません）。");
        }
      } catch (err) {
        setStatus("読み込みエラー: " + err.message, true);
      }
    }

    async function savePost() {
      const title = els.titleInput.value.trim();
      const body = els.bodyInput.value.trim();
      const slug = els.slugInput.value.trim();

      if (!title || !body) {
        setStatus("タイトルと本文は必須です。", true);
        return;
      }

      els.saveBtn.disabled = true;
      try {
        if (state.selectedSlug) {
          setStatus("記事を更新中...");
          const data = await apiRequest(
            "/api/posts/" + encodeURIComponent(state.selectedSlug),
            {
              method: "PATCH",
              body: JSON.stringify({ title, body }),
            },
          );
          const idx = state.posts.findIndex((p) => p.slug === state.selectedSlug);
          if (idx !== -1 && data.post) {
            state.posts[idx] = data.post;
          }
          renderList();
          setStatus("記事を更新しました: " + state.selectedSlug);
        } else {
          setStatus("新規記事を作成中...");
          const payload = slug ? { title, body, slug } : { title, body };
          const created = await apiRequest("/api/posts", {
            method: "POST",
            body: JSON.stringify(payload),
          });
          await loadPosts();
          if (created.slug) selectPost(created.slug);
          setStatus("記事を作成しました: " + created.slug);
        }
      } catch (err) {
        setStatus("保存エラー: " + err.message, true);
      } finally {
        els.saveBtn.disabled = false;
      }
    }

    async function deleteSelectedPost() {
      if (!state.selectedSlug) return;
      const slug = state.selectedSlug;
      els.confirmDeleteBtn.disabled = true;
      try {
        setStatus("記事を削除中...");
        await apiRequest("/api/posts/" + encodeURIComponent(slug), {
          method: "DELETE",
        });
        els.deleteDialog.close();
        state.posts = state.posts.filter((p) => p.slug !== slug);
        setNewMode();
        setStatus("記事を削除しました: " + slug);
      } catch (err) {
        els.deleteDialog.close();
        setStatus("削除エラー: " + err.message, true);
      } finally {
        els.confirmDeleteBtn.disabled = false;
      }
    }

    els.connForm.addEventListener("submit", (e) => {
      e.preventDefault();
      loadPosts();
    });
    els.searchInput.addEventListener("input", renderList);
    els.newPostBtn.addEventListener("click", setNewMode);
    els.saveBtn.addEventListener("click", savePost);
    els.deleteBtn.addEventListener("click", () => {
      if (!state.selectedSlug) return;
      els.deleteDialogText.textContent =
        "「" + els.titleInput.value + "」（slug: " + state.selectedSlug + "）を完全に削除します。この操作は取り消せません。";
      els.deleteDialog.showModal();
    });
    els.cancelDeleteBtn.addEventListener("click", () => els.deleteDialog.close());
    els.confirmDeleteBtn.addEventListener("click", deleteSelectedPost);

    // Init config from server / sessionStorage
    (async () => {
      try {
        const res = await fetch("/config");
        const cfg = await res.json();
        state.hasServerToken = Boolean(cfg.hasServerToken);
        const savedUrl = sessionStorage.getItem("mailpress_url") || cfg.defaultUrl || "";
        const savedToken = sessionStorage.getItem("mailpress_token") || "";
        if (savedUrl) els.siteUrl.value = savedUrl;
        if (savedToken) els.apiToken.value = savedToken;
        if (state.hasServerToken && !savedToken) {
          els.apiToken.placeholder = "環境変数 / .dev.vars から自動使用";
        }
        if (savedUrl && (savedToken || state.hasServerToken)) {
          loadPosts();
        }
      } catch {
        // ignore
      }
    })();
  </script>
</body>
</html>`;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);

  if (req.method === "GET" && url.pathname === "/") {
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(ADMIN_HTML);
    return;
  }

  if (req.method === "GET" && url.pathname === "/config") {
    sendJson(res, 200, {
      defaultUrl: DEFAULT_TARGET_URL,
      hasServerToken: Boolean(DEFAULT_API_TOKEN),
    });
    return;
  }

  if (url.pathname.startsWith("/proxy/api/")) {
    await handleProxy(req, res, url.pathname, url.search);
    return;
  }

  sendJson(res, 404, { error: "Not Found" });
});

server.listen(PORT, HOST, () => {
  console.log(`Mailpress Local Admin running at http://${HOST}:${PORT}`);
  if (DEFAULT_TARGET_URL) {
    console.log(`Default target: ${DEFAULT_TARGET_URL}`);
  }
});
