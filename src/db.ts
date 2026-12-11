export type PostSource = "email" | "api";

export interface Post {
  id: number;
  slug: string;
  title: string;
  body_md: string;
  source: PostSource;
  idempotency_key: string | null;
  created_at: string;
}

export interface CreatePostInput {
  slug?: string;
  title: string;
  body_md: string;
  source: PostSource;
  idempotency_key?: string | null;
  created_at?: string;
}

export type CreatePostResult =
  | { status: "created"; post: Post }
  | { status: "duplicate"; post: Post }
  | { status: "slug_conflict" };

const SLUG_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/;

export function isValidSlug(slug: string): boolean {
  return SLUG_PATTERN.test(slug);
}

/**
 * Generates a URL-safe slug in the format `YYYYMMDDHHmmss-<6-hex>`.
 */
export function generateSlug(date: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, "0");
  const timestamp = [
    date.getUTCFullYear(),
    pad(date.getUTCMonth() + 1),
    pad(date.getUTCDate()),
    pad(date.getUTCHours()),
    pad(date.getUTCMinutes()),
    pad(date.getUTCSeconds()),
  ].join("");

  const randomBytes = new Uint8Array(3);
  crypto.getRandomValues(randomBytes);
  const suffix = Array.from(randomBytes, (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");

  return `${timestamp}-${suffix}`;
}

export async function listPosts(
  db: D1Database,
  limit = 50,
  offset = 0,
): Promise<Post[]> {
  const { results } = await db
    .prepare(
      `SELECT id, slug, title, body_md, source, idempotency_key, created_at
       FROM posts
       ORDER BY created_at DESC, id DESC
       LIMIT ? OFFSET ?`,
    )
    .bind(limit, offset)
    .all<Post>();

  return results ?? [];
}

export async function countPosts(db: D1Database): Promise<number> {
  const row = await db
    .prepare(`SELECT COUNT(*) AS count FROM posts`)
    .first<{ count: number }>();

  return Number(row?.count ?? 0);
}

export async function getPostBySlug(
  db: D1Database,
  slug: string,
): Promise<Post | null> {
  const post = await db
    .prepare(
      `SELECT id, slug, title, body_md, source, idempotency_key, created_at
       FROM posts
       WHERE slug = ?
       LIMIT 1`,
    )
    .bind(slug)
    .first<Post>();

  return post ?? null;
}

export async function getPostByIdempotencyKey(
  db: D1Database,
  idempotencyKey: string,
): Promise<Post | null> {
  const post = await db
    .prepare(
      `SELECT id, slug, title, body_md, source, idempotency_key, created_at
       FROM posts
       WHERE idempotency_key = ?
       LIMIT 1`,
    )
    .bind(idempotencyKey)
    .first<Post>();

  return post ?? null;
}

/**
 * Inserts a new post with idempotency support via `INSERT OR IGNORE`.
 * If `idempotency_key` already exists, returns `{ status: "duplicate", post }`.
 */
export async function createPost(
  db: D1Database,
  input: CreatePostInput,
): Promise<CreatePostResult> {
  const idempotencyKey = input.idempotency_key?.trim() || null;

  if (idempotencyKey) {
    const existing = await getPostByIdempotencyKey(db, idempotencyKey);
    if (existing) {
      return { status: "duplicate", post: existing };
    }
  }

  const now = input.created_at ? new Date(input.created_at) : new Date();
  const createdAt = now.toISOString();
  const isCustomSlug = Boolean(input.slug);
  const maxAttempts = isCustomSlug ? 1 : 3;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const slug = isCustomSlug ? input.slug! : generateSlug(now);

    const result = await db
      .prepare(
        `INSERT OR IGNORE INTO posts (slug, title, body_md, source, idempotency_key, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(slug, input.title, input.body_md, input.source, idempotencyKey, createdAt)
      .run();

    const changes = result.meta?.changes ?? 0;

    if (changes > 0) {
      const created = await getPostBySlug(db, slug);
      if (created) {
        return { status: "created", post: created };
      }
      return {
        status: "created",
        post: {
          id: Number(result.meta?.last_row_id ?? 0),
          slug,
          title: input.title,
          body_md: input.body_md,
          source: input.source,
          idempotency_key: idempotencyKey,
          created_at: createdAt,
        },
      };
    }

    // 0 changes means a UNIQUE constraint (idempotency_key or slug) was hit.
    if (idempotencyKey) {
      const existing = await getPostByIdempotencyKey(db, idempotencyKey);
      if (existing) {
        return { status: "duplicate", post: existing };
      }
    }

    if (isCustomSlug) {
      return { status: "slug_conflict" };
    }
  }

  return { status: "slug_conflict" };
}

export interface UpdatePostInput {
  title?: string;
  body_md?: string;
}

export async function updatePostBySlug(
  db: D1Database,
  slug: string,
  input: UpdatePostInput,
): Promise<Post | null> {
  const existing = await getPostBySlug(db, slug);
  if (!existing) {
    return null;
  }

  const nextTitle = input.title ?? existing.title;
  const nextBody = input.body_md ?? existing.body_md;

  await db
    .prepare(
      `UPDATE posts
       SET title = ?, body_md = ?
       WHERE slug = ?`,
    )
    .bind(nextTitle, nextBody, slug)
    .run();

  return {
    ...existing,
    title: nextTitle,
    body_md: nextBody,
  };
}

export async function deletePostBySlug(
  db: D1Database,
  slug: string,
): Promise<boolean> {
  const result = await db
    .prepare(`DELETE FROM posts WHERE slug = ?`)
    .bind(slug)
    .run();

  return (result.meta?.changes ?? 0) > 0;
}

