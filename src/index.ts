import PostalMime from "postal-mime";
import {
  countPosts,
  createPost,
  deletePostBySlug,
  getPostBySlug,
  isValidSlug,
  listPosts,
  updatePostBySlug,
} from "./db";
import {
  renderAppleTouchIconPng,
  renderFaviconSvg,
  renderOgPng,
} from "./image";
import {
  LOCAL_TIME_SCRIPT_CSP_HASH,
  renderHomePage,
  renderNotFoundPage,
  renderPostPage,
  renderRssFeed,
} from "./templates";

export interface Env {
  DB: D1Database;
  SITE_TITLE?: string;
  ALLOWED_SENDERS?: string;
  ALLOWED_RECIPIENT?: string;
  API_TOKEN?: string;
}

const POSTS_PER_PAGE = 7;

const HOME_PATTERN = new URLPattern({ pathname: "/" });
const POST_PATTERN = new URLPattern({ pathname: "/posts/:slug" });
const FEED_PATTERN = new URLPattern({ pathname: "/feed.xml" });
const FAVICON_SVG_PATTERN = new URLPattern({ pathname: "/favicon.svg" });
const FAVICON_ICO_PATTERN = new URLPattern({ pathname: "/favicon.ico" });
const APPLE_ICON_PATTERN = new URLPattern({ pathname: "/apple-touch-icon.png" });
const OG_DEFAULT_PATTERN = new URLPattern({ pathname: "/og.png" });
const OG_POST_PATTERN = new URLPattern({ pathname: "/og/:slug.png" });
const API_POSTS_PATTERN = new URLPattern({ pathname: "/api/posts" });
const API_POST_DETAIL_PATTERN = new URLPattern({ pathname: "/api/posts/:slug" });

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Content-Security-Policy":
    `default-src 'none'; img-src 'self'; script-src '${LOCAL_TIME_SCRIPT_CSP_HASH}'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
};

function getSiteTitle(env: Env): string {
  return env.SITE_TITLE?.trim() || "Mailpress";
}

function htmlResponse(
  html: string,
  status: number,
  cacheControl: string,
): Response {
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": cacheControl,
      ...SECURITY_HEADERS,
    },
  });
}

function jsonResponse(data: unknown, status: number): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/**
 * Constant-time token comparison using SHA-256 digests so neither token length
 * nor character prefixes leak via timing side channels.
 */
async function verifyBearerToken(
  authHeader: string | null,
  expectedToken: string | undefined,
): Promise<boolean> {
  if (!expectedToken || !authHeader) {
    return false;
  }

  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1]) {
    return false;
  }

  const encoder = new TextEncoder();
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(match[1])),
    crypto.subtle.digest("SHA-256", encoder.encode(expectedToken)),
  ]);

  const a = new Uint8Array(providedHash);
  const b = new Uint8Array(expectedHash);

  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}

function parseAllowedSenders(raw: string | undefined): Set<string> {
  if (!raw) return new Set();
  return new Set(
    raw
      .split(",")
      .map((addr) => addr.trim().toLowerCase())
      .filter(Boolean),
  );
}

function stripHtmlTagsFallback(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .trim();
}

async function handleApiCreatePost(
  request: Request,
  env: Env,
): Promise<Response> {
  const authorized = await verifyBearerToken(
    request.headers.get("Authorization"),
    env.API_TOKEN,
  );
  if (!authorized) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return jsonResponse({ error: "Request body must be a JSON object" }, 400);
  }

  const record = payload as Record<string, unknown>;
  const rawTitle = typeof record.title === "string" ? record.title.trim() : "";
  const rawBody =
    typeof record.body === "string"
      ? record.body.replace(/\r\n?/g, "\n").trim()
      : "";
  const rawSlug =
    typeof record.slug === "string" ? record.slug.trim() : undefined;

  if (!rawTitle || !rawBody) {
    return jsonResponse(
      { error: "Both 'title' and 'body' are required and must be non-empty" },
      400,
    );
  }

  if (rawSlug && !isValidSlug(rawSlug)) {
    return jsonResponse(
      {
        error:
          "Invalid 'slug'. Use 1-100 ASCII letters, numbers, hyphens, or underscores starting with an alphanumeric character.",
      },
      400,
    );
  }

  const idempotencyKey = request.headers.get("Idempotency-Key")?.trim() || null;

  const result = await createPost(env.DB, {
    slug: rawSlug || undefined,
    title: rawTitle,
    body_md: rawBody,
    source: "api",
    idempotency_key: idempotencyKey,
  });

  if (result.status === "slug_conflict") {
    return jsonResponse({ error: "Slug already exists" }, 409);
  }

  const origin = new URL(request.url).origin;
  const postUrl = `${origin}/posts/${encodeURIComponent(result.post.slug)}`;
  const statusCode = result.status === "duplicate" ? 200 : 201;

  return jsonResponse(
    {
      id: result.post.id,
      slug: result.post.slug,
      title: result.post.title,
      url: postUrl,
      created_at: result.post.created_at,
      duplicated: result.status === "duplicate",
    },
    statusCode,
  );
}

async function handleApiListPosts(
  request: Request,
  env: Env,
): Promise<Response> {
  const authorized = await verifyBearerToken(
    request.headers.get("Authorization"),
    env.API_TOKEN,
  );
  if (!authorized) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  const url = new URL(request.url);
  const rawLimit = Number(url.searchParams.get("limit") ?? "100");
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(Math.trunc(rawLimit), 1), 200)
    : 100;

  const posts = await listPosts(env.DB, limit);
  return jsonResponse({ posts }, 200);
}

async function handleApiPostDetail(
  request: Request,
  env: Env,
  rawSlug: string | undefined,
): Promise<Response> {
  const authorized = await verifyBearerToken(
    request.headers.get("Authorization"),
    env.API_TOKEN,
  );
  if (!authorized) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  let slug = "";
  try {
    slug = rawSlug ? decodeURIComponent(rawSlug) : "";
  } catch {
    return jsonResponse({ error: "Invalid slug" }, 400);
  }

  if (!slug) {
    return jsonResponse({ error: "Post not found" }, 404);
  }

  if (request.method === "GET") {
    const post = await getPostBySlug(env.DB, slug);
    if (!post) {
      return jsonResponse({ error: "Post not found" }, 404);
    }
    return jsonResponse({ post }, 200);
  }

  if (request.method === "PATCH") {
    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON body" }, 400);
    }

    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return jsonResponse({ error: "Request body must be a JSON object" }, 400);
    }

    const record = payload as Record<string, unknown>;
    const hasTitle = "title" in record;
    const hasBody = "body" in record;

    if (!hasTitle && !hasBody) {
      return jsonResponse(
        { error: "At least one of 'title' or 'body' is required" },
        400,
      );
    }

    const nextTitle =
      hasTitle && typeof record.title === "string"
        ? record.title.trim()
        : undefined;
    const nextBody =
      hasBody && typeof record.body === "string"
        ? record.body.replace(/\r\n?/g, "\n").trim()
        : undefined;

    if ((hasTitle && !nextTitle) || (hasBody && !nextBody)) {
      return jsonResponse(
        { error: "'title' and 'body' must be non-empty strings when provided" },
        400,
      );
    }

    const updated = await updatePostBySlug(env.DB, slug, {
      title: nextTitle,
      body_md: nextBody,
    });

    if (!updated) {
      return jsonResponse({ error: "Post not found" }, 404);
    }

    return jsonResponse({ post: updated }, 200);
  }

  if (request.method === "DELETE") {
    const deleted = await deletePostBySlug(env.DB, slug);
    if (!deleted) {
      return jsonResponse({ error: "Post not found" }, 404);
    }
    return jsonResponse({ deleted: true, slug }, 200);
  }

  return jsonResponse({ error: "Method Not Allowed" }, 405);
}

export default {
  async fetch(
    request: Request,
    env: Env,
    _ctx: ExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);
    const siteTitle = getSiteTitle(env);

    // GET / POST /api/posts
    if (API_POSTS_PATTERN.test(request.url)) {
      if (request.method === "GET") {
        return handleApiListPosts(request, env);
      }
      if (request.method === "POST") {
        return handleApiCreatePost(request, env);
      }
      return jsonResponse({ error: "Method Not Allowed" }, 405);
    }

    // GET / PATCH / DELETE /api/posts/:slug
    const apiPostMatch = API_POST_DETAIL_PATTERN.exec(request.url);
    if (apiPostMatch) {
      return handleApiPostDetail(request, env, apiPostMatch.pathname.groups.slug);
    }

    // GET / (7 posts per page pagination via ?page=N)
    if (HOME_PATTERN.test(request.url)) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response("Method Not Allowed", { status: 405 });
      }
      const rawPage = url.searchParams.get("page");
      let currentPage = 1;
      if (rawPage !== null) {
        const parsedPage = Number(rawPage);
        if (!Number.isInteger(parsedPage) || parsedPage < 1) {
          return htmlResponse(
            renderNotFoundPage(siteTitle, url.origin),
            404,
            "no-store",
          );
        }
        currentPage = parsedPage;
      }

      const totalCount = await countPosts(env.DB);
      const totalPages = Math.max(1, Math.ceil(totalCount / POSTS_PER_PAGE));

      if (currentPage > totalPages) {
        return htmlResponse(
          renderNotFoundPage(siteTitle, url.origin),
          404,
          "no-store",
        );
      }

      const offset = (currentPage - 1) * POSTS_PER_PAGE;
      const posts = await listPosts(env.DB, POSTS_PER_PAGE, offset);
      const html = renderHomePage(posts, siteTitle, url.origin, {
        currentPage,
        totalPages,
        totalCount,
      });
      return htmlResponse(
        html,
        200,
        "public, max-age=60, s-maxage=300, stale-while-revalidate=600",
      );
    }

    // GET /posts/:slug
    const postMatch = POST_PATTERN.exec(request.url);
    if (postMatch) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response("Method Not Allowed", { status: 405 });
      }
      const rawSlug = postMatch.pathname.groups.slug;
      let slug = "";
      try {
        slug = rawSlug ? decodeURIComponent(rawSlug) : "";
      } catch {
        return htmlResponse(
          renderNotFoundPage(siteTitle, url.origin),
          404,
          "no-store",
        );
      }

      const post = slug ? await getPostBySlug(env.DB, slug) : null;
      if (!post) {
        return htmlResponse(
          renderNotFoundPage(siteTitle, url.origin),
          404,
          "no-store",
        );
      }

      const html = renderPostPage(post, siteTitle, url.origin);
      return htmlResponse(
        html,
        200,
        "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
      );
    }

    // GET /feed.xml
    if (FEED_PATTERN.test(request.url)) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response("Method Not Allowed", { status: 405 });
      }
      const posts = await listPosts(env.DB, 10);
      const xml = renderRssFeed(posts, siteTitle, url.origin);
      return new Response(xml, {
        status: 200,
        headers: {
          "Content-Type": "application/rss+xml; charset=utf-8",
          "Cache-Control": "public, max-age=300, s-maxage=600",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    // GET /favicon.svg
    if (FAVICON_SVG_PATTERN.test(request.url)) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response("Method Not Allowed", { status: 405 });
      }
      return new Response(renderFaviconSvg(), {
        status: 200,
        headers: {
          "Content-Type": "image/svg+xml; charset=utf-8",
          "Cache-Control": "public, max-age=86400, s-maxage=604800",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    // GET /favicon.ico -> redirect to /favicon.svg
    if (FAVICON_ICO_PATTERN.test(request.url)) {
      return Response.redirect(`${url.origin}/favicon.svg`, 302);
    }

    // GET /apple-touch-icon.png
    if (APPLE_ICON_PATTERN.test(request.url)) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response("Method Not Allowed", { status: 405 });
      }
      const png = renderAppleTouchIconPng();
      return new Response(png, {
        status: 200,
        headers: {
          "Content-Type": "image/png",
          "Cache-Control": "public, max-age=86400, s-maxage=604800",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    // GET /og.png
    if (OG_DEFAULT_PATTERN.test(request.url)) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response("Method Not Allowed", { status: 405 });
      }
      const png = await renderOgPng({ title: siteTitle });
      return new Response(png, {
        status: 200,
        headers: {
          "Content-Type": "image/png",
          "Cache-Control": "public, max-age=86400, s-maxage=604800",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    // GET /og/:slug.png
    const ogPostMatch = OG_POST_PATTERN.exec(request.url);
    if (ogPostMatch) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response("Method Not Allowed", { status: 405 });
      }
      const rawSlug = ogPostMatch.pathname.groups.slug ?? "";
      let slug = "";
      try {
        slug = decodeURIComponent(rawSlug);
      } catch {
        return new Response("Not Found", { status: 404 });
      }
      const post = slug ? await getPostBySlug(env.DB, slug) : null;
      if (!post) {
        return new Response("Not Found", { status: 404 });
      }
      const png = await renderOgPng({
        title: post.title,
        subtitle: siteTitle,
      });
      return new Response(png, {
        status: 200,
        headers: {
          "Content-Type": "image/png",
          "Cache-Control": "public, max-age=86400, s-maxage=604800",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    return htmlResponse(
      renderNotFoundPage(siteTitle, url.origin),
      404,
      "no-store",
    );
  },

  async email(
    message: ForwardableEmailMessage,
    env: Env,
    _ctx: ExecutionContext,
  ): Promise<void> {
    // 1. Validate sender
    const allowedSenders = parseAllowedSenders(env.ALLOWED_SENDERS);
    const sender = message.from.trim().toLowerCase();
    if (allowedSenders.size === 0 || !allowedSenders.has(sender)) {
      message.setReject("Unauthorized sender");
      return;
    }

    // 2. Validate recipient (if configured)
    const allowedRecipient = env.ALLOWED_RECIPIENT?.trim().toLowerCase();
    if (allowedRecipient) {
      const recipient = message.to.trim().toLowerCase();
      if (recipient !== allowedRecipient) {
        message.setReject("Unauthorized recipient");
        return;
      }
    }

    // 3. Parse MIME message with postal-mime
    const parser = new PostalMime();
    const rawEmail = await new Response(message.raw).arrayBuffer();
    const parsed = await parser.parse(rawEmail);

    const title = parsed.subject?.trim() || "無題";
    const plainText = parsed.text?.replace(/\r\n?/g, "\n").trim() ?? "";
    const bodyMd =
      plainText || (parsed.html ? stripHtmlTagsFallback(parsed.html) : "");

    if (!bodyMd) {
      message.setReject("Empty email body");
      return;
    }

    const idempotencyKey =
      parsed.messageId?.trim() ||
      message.headers.get("message-id")?.trim() ||
      null;

    // 4. Save to D1 (idempotent on Message-ID)
    await createPost(env.DB, {
      title,
      body_md: bodyMd,
      source: "email",
      idempotency_key: idempotencyKey,
    });
  },
} satisfies ExportedHandler<Env>;
