import type { Post } from "./db";
import { escapeHtml, extractExcerpt, markdownToHtml } from "./markdown";

const BASE_CSS = `
:root {
  color-scheme: light dark;
  --bg: #ffffff;
  --surface: #f7f7f8;
  --text: #1c1e21;
  --muted: #5c6370;
  --border: #e5e7eb;
  --accent: #0f62fe;
  --accent-hover: #0043ce;
  --code-bg: #f3f4f6;
}

@media (prefers-color-scheme: dark) {
  :root {
    --bg: #111315;
    --surface: #1a1d21;
    --text: #e6e8eb;
    --muted: #9aa1ac;
    --border: #2a2f36;
    --accent: #6ea8fe;
    --accent-hover: #9ec5fe;
    --code-bg: #1f242a;
  }
}

*, *::before, *::after {
  box-sizing: border-box;
}

html {
  font-size: 16px;
  -webkit-text-size-adjust: 100%;
}

body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Hiragino Sans",
    "Hiragino Kaku Gothic ProN", "Yu Gothic UI", "Noto Sans JP", sans-serif;
  line-height: 1.75;
  overflow-wrap: break-word;
}

.container {
  max-width: 68ch;
  margin: 0 auto;
  padding: 2rem 1.25rem 4rem;
}

.site-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 1rem;
  padding-bottom: 1.25rem;
  margin-bottom: 2.25rem;
  border-bottom: 1px solid var(--border);
}

.site-title {
  margin: 0;
  font-size: 1.35rem;
  font-weight: 700;
  letter-spacing: -0.01em;
}

.site-title a {
  color: var(--text);
  text-decoration: none;
}

.site-title a:hover {
  color: var(--accent);
}

.site-nav a {
  color: var(--muted);
  font-size: 0.9rem;
  text-decoration: none;
}

.site-nav a:hover {
  color: var(--accent);
  text-decoration: underline;
}

.post-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.post-item {
  padding: 1.4rem 0;
  border-bottom: 1px solid var(--border);
}

.post-item:first-child {
  padding-top: 0;
}

.post-item-title {
  margin: 0 0 0.35rem;
  font-size: 1.25rem;
  line-height: 1.4;
}

.post-item-title a {
  color: var(--text);
  text-decoration: none;
}

.post-item-title a:hover {
  color: var(--accent);
}

.post-meta {
  display: block;
  font-size: 0.875rem;
  color: var(--muted);
  margin-bottom: 0.6rem;
}

.post-excerpt {
  margin: 0;
  color: var(--muted);
  font-size: 0.95rem;
}

.post-article header {
  margin-bottom: 2rem;
}

.post-article h1 {
  margin: 0 0 0.5rem;
  font-size: 1.85rem;
  line-height: 1.3;
  letter-spacing: -0.015em;
}

.post-body h1,
.post-body h2,
.post-body h3,
.post-body h4,
.post-body h5,
.post-body h6 {
  margin: 1.8em 0 0.6em;
  line-height: 1.35;
}

.post-body h2 {
  font-size: 1.4rem;
  padding-bottom: 0.25rem;
  border-bottom: 1px solid var(--border);
}

.post-body h3 {
  font-size: 1.2rem;
}

.post-body p {
  margin: 0 0 1.2em;
}

.post-body a {
  color: var(--accent);
  text-underline-offset: 0.2em;
}

.post-body a:hover {
  color: var(--accent-hover);
}

.post-body ul,
.post-body ol {
  margin: 0 0 1.2em;
  padding-left: 1.6em;
}

.post-body li {
  margin: 0.3em 0;
}

.post-body blockquote {
  margin: 1.2em 0;
  padding: 0.6rem 1rem;
  border-left: 3px solid var(--border);
  background: var(--surface);
  color: var(--muted);
}

.post-body blockquote > :last-child {
  margin-bottom: 0;
}

.post-body code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.88em;
  background: var(--code-bg);
  padding: 0.15em 0.35em;
  border-radius: 4px;
}

.post-body pre {
  margin: 1.2em 0;
  padding: 1rem;
  background: var(--code-bg);
  border: 1px solid var(--border);
  border-radius: 6px;
  overflow-x: auto;
  line-height: 1.55;
}

.post-body pre code {
  background: transparent;
  padding: 0;
  border-radius: 0;
  font-size: 0.875rem;
}

.post-body hr {
  border: 0;
  border-top: 1px solid var(--border);
  margin: 2rem 0;
}

.back-link {
  display: inline-block;
  margin-top: 2.5rem;
  color: var(--accent);
  text-decoration: none;
  font-size: 0.95rem;
}

.back-link:hover {
  text-decoration: underline;
}

.pagination {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  margin-top: 2.25rem;
  font-size: 0.925rem;
}

.pagination a {
  color: var(--accent);
  text-decoration: none;
}

.pagination a:hover {
  text-decoration: underline;
}

.pagination-disabled {
  color: var(--muted);
  opacity: 0.45;
  user-select: none;
}

.pagination-info {
  color: var(--muted);
  font-size: 0.85rem;
}

.empty-state,
.not-found {
  padding: 2rem 0;
  color: var(--muted);
}

.site-footer {
  margin-top: 3.5rem;
  padding-top: 1.25rem;
  border-top: 1px solid var(--border);
  font-size: 0.825rem;
  color: var(--muted);
}

.site-footer a {
  color: var(--muted);
  text-decoration: underline;
  text-underline-offset: 0.2em;
}

.site-footer a:hover {
  color: var(--accent);
}

@media (max-width: 600px) {
  .container {
    padding: 1.25rem 1rem 3rem;
  }
  .post-article h1 {
    font-size: 1.5rem;
  }
}
`.trim();

const LOCAL_TIME_SCRIPT =
  "document.querySelectorAll('time[datetime]').forEach(function(e){var d=new Date(e.dateTime);if(!isNaN(d)){var p=function(n){return String(n).padStart(2,'0')};e.textContent=d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes());}});";

export const LOCAL_TIME_SCRIPT_CSP_HASH =
  "sha256-5pPJ0ZrAaCgMI8x1/vyvQq/VzFEYrqO+k5huvl0rPeE=";

function formatDisplayDate(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  const jst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  const yyyy = jst.getUTCFullYear();
  const mm = String(jst.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(jst.getUTCDate()).padStart(2, "0");
  const hh = String(jst.getUTCHours()).padStart(2, "0");
  const min = String(jst.getUTCMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${min} JST`;
}

function serializeJsonLd(data: Record<string, unknown>): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

function renderLayout(options: {
  pageTitle: string;
  siteTitle: string;
  description: string;
  canonicalUrl?: string;
  prevUrl?: string;
  nextUrl?: string;
  ogType: "website" | "article";
  ogTitle: string;
  ogImageUrl: string;
  publishedTime?: string;
  isHome?: boolean;
  jsonLd?: Record<string, unknown>;
  bodyHtml: string;
}): string {
  const safePageTitle = escapeHtml(options.pageTitle);
  const safeSiteTitle = escapeHtml(options.siteTitle);
  const safeDesc = escapeHtml(options.description);
  const safeOgTitle = escapeHtml(options.ogTitle);
  const safeOgImage = escapeHtml(options.ogImageUrl);

  const canonicalTag = options.canonicalUrl
    ? `\n  <link rel="canonical" href="${escapeHtml(options.canonicalUrl)}" />`
    : "";
  const prevTag = options.prevUrl
    ? `\n  <link rel="prev" href="${escapeHtml(options.prevUrl)}" />`
    : "";
  const nextTag = options.nextUrl
    ? `\n  <link rel="next" href="${escapeHtml(options.nextUrl)}" />`
    : "";
  const ogUrlTag = options.canonicalUrl
    ? `\n  <meta property="og:url" content="${escapeHtml(options.canonicalUrl)}" />`
    : "";
  const publishedTag = options.publishedTime
    ? `\n  <meta property="article:published_time" content="${escapeHtml(options.publishedTime)}" />`
    : "";
  const jsonLdTag = options.jsonLd
    ? `\n  <script type="application/ld+json">${serializeJsonLd(options.jsonLd)}</script>`
    : "";

  const siteTitleEl = options.isHome
    ? `<h1 class="site-title"><a href="/">${safeSiteTitle}</a></h1>`
    : `<p class="site-title"><a href="/">${safeSiteTitle}</a></p>`;

  return `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safePageTitle}</title>
  <meta name="description" content="${safeDesc}" />${canonicalTag}${prevTag}${nextTag}
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
  <link rel="alternate" type="application/rss+xml" title="${safeSiteTitle} RSS" href="/feed.xml" />
  <meta property="og:site_name" content="${safeSiteTitle}" />
  <meta property="og:type" content="${options.ogType}" />
  <meta property="og:locale" content="ja_JP" />
  <meta property="og:title" content="${safeOgTitle}" />
  <meta property="og:description" content="${safeDesc}" />${ogUrlTag}
  <meta property="og:image" content="${safeOgImage}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />${publishedTag}
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${safeOgTitle}" />
  <meta name="twitter:description" content="${safeDesc}" />
  <meta name="twitter:image" content="${safeOgImage}" />${jsonLdTag}
  <style>${BASE_CSS}</style>
</head>
<body>
  <div class="container">
    <header class="site-header">
      ${siteTitleEl}
      <nav class="site-nav" aria-label="サイトナビゲーション">
        <a href="/feed.xml">RSS</a>
      </nav>
    </header>
    <main id="main">
      ${options.bodyHtml}
    </main>
    <footer class="site-footer">
      Powered by <a href="https://github.com/Nagatani/Mailpress" rel="noopener noreferrer">Mailpress</a>
    </footer>
  </div>
  <script>${LOCAL_TIME_SCRIPT}</script>
</body>
</html>`;
}

export interface PaginationInfo {
  currentPage: number;
  totalPages: number;
  totalCount: number;
}

function pageHref(page: number): string {
  return page <= 1 ? "/" : `/?page=${page}`;
}

export function renderHomePage(
  posts: Post[],
  siteTitle: string,
  origin: string,
  pagination: PaginationInfo,
): string {
  const normalizedOrigin = origin.replace(/\/+$/, "");
  const { currentPage, totalPages } = pagination;
  const pageUrl = `${normalizedOrigin}${pageHref(currentPage)}`;
  const prevUrl =
    currentPage > 1
      ? `${normalizedOrigin}${pageHref(currentPage - 1)}`
      : undefined;
  const nextUrl =
    currentPage < totalPages
      ? `${normalizedOrigin}${pageHref(currentPage + 1)}`
      : undefined;
  const ogImageUrl = `${normalizedOrigin}/og.png`;
  const description = `${siteTitle} — 最新の記事一覧`;
  const pageTitle =
    currentPage > 1 ? `${siteTitle} (${currentPage}ページ目)` : siteTitle;

  const paginationHtml =
    totalPages > 1
      ? `\n<nav class="pagination" aria-label="ページネーション">
  ${
    currentPage > 1
      ? `<a href="${pageHref(currentPage - 1)}" rel="prev">← 新しい記事</a>`
      : `<span class="pagination-disabled" aria-disabled="true">← 新しい記事</span>`
  }
  <span class="pagination-info">${currentPage} / ${totalPages}</span>
  ${
    currentPage < totalPages
      ? `<a href="${pageHref(currentPage + 1)}" rel="next">過去の記事 →</a>`
      : `<span class="pagination-disabled" aria-disabled="true">過去の記事 →</span>`
  }
</nav>`
      : "";

  const listHtml =
    posts.length === 0
      ? `<p class="empty-state">まだ記事がありません。メールまたはAPIから最初の記事を投稿してください。</p>`
      : `<section aria-label="記事一覧">
<ul class="post-list">
${posts
  .map((post) => {
    const safeTitle = escapeHtml(post.title);
    const safeSlug = encodeURIComponent(post.slug);
    const safeDateAttr = escapeHtml(post.created_at);
    const displayDate = escapeHtml(formatDisplayDate(post.created_at));
    const excerpt = escapeHtml(extractExcerpt(post.body_md, 160));
    return `  <li class="post-item">
    <article>
      <h2 class="post-item-title"><a href="/posts/${safeSlug}">${safeTitle}</a></h2>
      <time class="post-meta" datetime="${safeDateAttr}">${displayDate}</time>
      ${excerpt ? `<p class="post-excerpt">${excerpt}</p>` : ""}
    </article>
  </li>`;
  })
  .join("\n")}
</ul>${paginationHtml}
</section>`;

  return renderLayout({
    pageTitle,
    siteTitle,
    description,
    canonicalUrl: pageUrl,
    prevUrl,
    nextUrl,
    ogType: "website",
    ogTitle: pageTitle,
    ogImageUrl,
    isHome: true,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "Blog",
      name: siteTitle,
      url: `${normalizedOrigin}/`,
      inLanguage: "ja",
    },
    bodyHtml: listHtml,
  });
}

export function renderPostPage(
  post: Post,
  siteTitle: string,
  origin: string,
): string {
  const normalizedOrigin = origin.replace(/\/+$/, "");
  const encodedSlug = encodeURIComponent(post.slug);
  const postUrl = `${normalizedOrigin}/posts/${encodedSlug}`;
  const ogImageUrl = `${normalizedOrigin}/og/${encodedSlug}.png`;
  const description = extractExcerpt(post.body_md, 140) || post.title;

  const safeTitle = escapeHtml(post.title);
  const safeDateAttr = escapeHtml(post.created_at);
  const displayDate = escapeHtml(formatDisplayDate(post.created_at));
  const contentHtml = markdownToHtml(post.body_md);

  const bodyHtml = `<article class="post-article">
  <header>
    <h1>${safeTitle}</h1>
    <time class="post-meta" datetime="${safeDateAttr}">${displayDate}</time>
  </header>
  <div class="post-body">
    ${contentHtml}
  </div>
</article>
<nav aria-label="記事ナビゲーション">
  <a class="back-link" href="/">← 記事一覧へ戻る</a>
</nav>`;

  return renderLayout({
    pageTitle: `${post.title} — ${siteTitle}`,
    siteTitle,
    description,
    canonicalUrl: postUrl,
    ogType: "article",
    ogTitle: post.title,
    ogImageUrl,
    publishedTime: post.created_at,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      headline: post.title,
      description,
      datePublished: post.created_at,
      mainEntityOfPage: postUrl,
      image: ogImageUrl,
      publisher: {
        "@type": "Organization",
        name: siteTitle,
      },
      inLanguage: "ja",
    },
    bodyHtml,
  });
}

export function renderNotFoundPage(siteTitle: string, origin: string): string {
  const normalizedOrigin = origin.replace(/\/+$/, "");
  const bodyHtml = `<section class="not-found" aria-labelledby="not-found-title">
  <h1 id="not-found-title">404 Not Found</h1>
  <p>指定されたページまたは記事は見つかりませんでした。</p>
  <a class="back-link" href="/">← 記事一覧へ戻る</a>
</section>`;

  return renderLayout({
    pageTitle: `404 Not Found — ${siteTitle}`,
    siteTitle,
    description: "指定されたページまたは記事は見つかりませんでした。",
    ogType: "website",
    ogTitle: `404 Not Found — ${siteTitle}`,
    ogImageUrl: `${normalizedOrigin}/og.png`,
    bodyHtml,
  });
}

function escapeXml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function renderRssFeed(
  posts: Post[],
  siteTitle: string,
  origin: string,
): string {
  const normalizedOrigin = origin.replace(/\/+$/, "");
  const safeSiteTitle = escapeXml(siteTitle);
  const feedUrl = `${normalizedOrigin}/feed.xml`;
  const lastBuildDate =
    posts[0]?.created_at
      ? new Date(posts[0].created_at).toUTCString()
      : new Date().toUTCString();

  const itemsXml = posts
    .map((post) => {
      const postUrl = `${normalizedOrigin}/posts/${encodeURIComponent(post.slug)}`;
      const pubDate = new Date(post.created_at).toUTCString();
      const excerpt = extractExcerpt(post.body_md, 240);
      return `    <item>
      <title>${escapeXml(post.title)}</title>
      <link>${escapeXml(postUrl)}</link>
      <guid isPermaLink="true">${escapeXml(postUrl)}</guid>
      <pubDate>${escapeXml(pubDate)}</pubDate>
      <description>${escapeXml(excerpt)}</description>
    </item>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${safeSiteTitle}</title>
    <link>${escapeXml(normalizedOrigin)}/</link>
    <description>${safeSiteTitle} RSS Feed</description>
    <language>ja</language>
    <lastBuildDate>${escapeXml(lastBuildDate)}</lastBuildDate>
    <atom:link href="${escapeXml(feedUrl)}" rel="self" type="application/rss+xml" />
${itemsXml}
  </channel>
</rss>`;
}
