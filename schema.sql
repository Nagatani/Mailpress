-- Mailpress D1 Initial Schema
-- Cloudflare D1 (SQLite)

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  body_md TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('email', 'api')),
  idempotency_key TEXT UNIQUE,
  created_at TEXT NOT NULL
);

-- 公開記事一覧（新しい順）およびRSSフィード取得を高速化するインデックス
CREATE INDEX IF NOT EXISTS idx_posts_created_at_desc
  ON posts (created_at DESC);
