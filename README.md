# Mailpress

**Mailpress** は、**単一の Cloudflare Worker** と **Cloudflare D1** のみで構成される、シンプルで堅牢なサーバーレスブログサービスです。
既存の独自ドメイン（Cloudflare DNS 管理下）を使い、**メール送信（Cloudflare Email Routing）** または **HTTP API** から Markdown 記事を投稿・公開できます。

## 特徴

- **最小依存・ゼロフレームワーク:** ランタイム依存はメール解析用の `postal-mime` のみ。Web ルーティングは標準 `URLPattern`、Markdown 変換と HTML/CSS/RSS 生成はすべて TypeScript で自前実装しています。
- **2つの投稿経路:**
  - **メール投稿 (`email` ハンドラ):** 許可された送信元 (`ALLOWED_SENDERS`) からのメールを受信し、件名をタイトル・本文を Markdown として保存。
  - **HTTP API 投稿 (`POST /api/posts`):** Bearer トークン認証（タイミング攻撃対策済み）で JSON 投稿を受理。
- **堅牢性・セキュリティ:**
  - `Message-ID` / `Idempotency-Key` による二重投稿防止（べき等性）。
  - 生 HTML エスケープ、`javascript:` 等の危険な URL スキーム遮断、厳格な CSP ヘッダによる XSS 対策。
  - ライト / ダークモード対応のレスポンシブ CSS と RSS 2.0 フィード (`/feed.xml`)。

---

## ディレクトリ構成

```text
mailpress/
├── package.json          # name: "mailpress" / ランタイム依存は postal-mime のみ
├── tsconfig.json         # TypeScript 厳格設定
├── wrangler.toml         # Worker / D1 バインディング / 環境変数テンプレート
├── schema.sql            # Cloudflare D1 初期スキーマ定義
├── src/
│   ├── index.ts          # fetch / email エントリポイント・ルーティング
│   ├── db.ts             # D1 クエリ操作・べき等性制御
│   ├── markdown.ts       # 依存ゼロの安全な Markdown-to-HTML 変換器
│   └── templates.ts      # HTML / CSS / RSS 2.0 テンプレート生成
└── README.md             # 本手順書
```

---

## 1. ローカル開発・動作確認

### 前提条件

- Node.js 20 以上
- Cloudflare アカウント（本番デプロイ時）

### 依存パッケージのインストール

```bash
npm install
```

### ローカル環境変数ファイル（`.dev.vars`）の作成

プロジェクトルートに `.dev.vars` を作成し、ローカルテスト用の `API_TOKEN` 等を設定します（`.dev.vars` は Git 管理対象外です）。

```dotenv
API_TOKEN=dev-secret-token
ALLOWED_SENDERS=you@example.com
ALLOWED_RECIPIENT=post@yourdomain.com
```

### ローカル D1 データベースへのマイグレーション適用

```bash
npm run db:migrate:local
```

### 開発サーバーの起動

```bash
npm run dev
```

デフォルトで `http://localhost:8787` で起動します。

### 動作確認（HTTP API / 閲覧画面 / RSS）

1. **API で記事を投稿:**

```bash
curl -X POST http://localhost:8787/api/posts \
  -H "Authorization: Bearer dev-secret-token" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: first-post-001" \
  -d '{
    "title": "Mailpress へようこそ",
    "body": "# はじめに\n\nこれは **Mailpress** の最初の記事です。\n\n- メールから投稿できます\n- HTTP API からも投稿できます\n\n> シンプルに長く運用できるブログを目指しています。",
    "slug": "welcome"
  }'
```

同じ `Idempotency-Key` で再度リクエストすると、記事は重複作成されず `200 OK`（`"duplicated": true`）が返ります。

2. **ブラウザまたは curl で各ページを確認:**
   - 記事一覧: `http://localhost:8787/`
   - 記事詳細: `http://localhost:8787/posts/welcome`
   - RSS フィード: `http://localhost:8787/feed.xml`

### 動作確認（メール受信ハンドラのローカルテスト）

`wrangler dev` 起動中、以下のコマンドでローカルの `email()` ハンドラをシミュレートできます。

```bash
curl --request POST 'http://localhost:8787/cdn-cgi/handler/email' \
  --url-query 'from=you@example.com' \
  --url-query 'to=post@yourdomain.com' \
  --header 'Content-Type: application/json' \
  --data-raw $'From: you@example.com\r\nTo: post@yourdomain.com\r\nSubject: メールからのテスト投稿\r\nMessage-ID: <test-001@example.com>\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n## メール投稿テスト\r\n\r\nメール本文がそのまま **Markdown** として公開されます。'
```

未登録の送信元（例: `from=attacker@example.com`）で送信すると `Unauthorized sender` で拒否されます。

### 型チェック

```bash
npm run typecheck
```

---

## 2. Cloudflare へのデプロイ手順

### Step 1: Cloudflare にログイン

```bash
npx wrangler login
```

### Step 2: 本番用 D1 データベースの作成

```bash
npx wrangler d1 create mailpress-db
```

出力された `database_id` をコピーし、`wrangler.toml` の `REPLACE_WITH_YOUR_D1_DATABASE_ID` を書き換えます。
**注意:** `wrangler d1 create` の出力例では `binding = "mailpress_db"` と表示されますが、コード側では `env.DB` を参照しているため、`binding = "DB"` のまま変更しないでください。

```toml
[[d1_databases]]
binding = "DB"
database_name = "mailpress-db"
database_id = "<発行された database_id>"
```

### Step 3: 環境変数と Secrets の設定

公開しても問題ないサイト名のみ、`wrangler.toml` の `[vars]` セクションで設定します。

```toml
[vars]
SITE_TITLE = "Mailpress"
```

API 認証トークンと投稿用メールアドレスは、Public リポジトリで公開されないよう Cloudflare Secrets に登録します。

```bash
# API 認証トークン（例: openssl rand -hex 32 で生成した値を貼り付け）
npx wrangler secret put API_TOKEN

# メール投稿を許可する送信元アドレス（カンマ区切りで複数指定可）
npx wrangler secret put ALLOWED_SENDERS

# メール投稿を受け付ける宛先アドレス（任意：設定すると宛先一致も検証）
npx wrangler secret put ALLOWED_RECIPIENT
```

### Step 4: 本番 D1 データベースへスキーマ適用

```bash
npm run db:migrate:remote
```

### Step 5: Worker のデプロイ

```bash
npm run deploy
```

---

## 3. 独自ドメインの DNS 設定（Custom Domains）

Cloudflare DNS 管理下の独自ドメイン（例: `blog.yourdomain.com` または `yourdomain.com`）でブログを公開します。

1. Cloudflare ダッシュボードにログインし、**Workers & Pages** → **`mailpress`** を開きます。
2. **Settings** → **Domains & Routes** → **Add** → **Custom Domain** を選択します。
3. 公開したいドメイン（例: `blog.yourdomain.com`）を入力して **Add Custom Domain** をクリックします。
   - Cloudflare が自動的に DNS レコード（Worker ルート）と SSL/TLS 証明書を発行・設定します。

> `wrangler.toml` で管理したい場合は、`routes = [{ pattern = "blog.yourdomain.com", custom_domain = true }]` を追記して再デプロイすることも可能です。

---

## 4. Cloudflare Email Routing の設定手順

独自ドメイン宛てのメールを `mailpress` Worker に直接ルーティングします。

1. Cloudflare ダッシュボードで対象ドメインを選択し、左メニューから **Email** → **Email Routing** を開きます。
2. 初回利用時は **Get started** / **Enable Email Routing** をクリックし、表示される **MX レコード** と **SPF (TXT) レコード** を DNS に自動追加します。
3. **Routing rules** タブを開き、**Custom addresses** の **Create address** をクリックします。
4. 以下のように設定して **Save** をクリックします：
   - **Custom address:** 投稿用アドレス（例: `post@yourdomain.com` — Secret に登録した `ALLOWED_RECIPIENT` と一致させる）
   - **Action:** **Send to a Worker**
   - **Destination:** `mailpress`
5. 許可された送信元アドレス（`ALLOWED_SENDERS` に登録したアドレス）から、`post@yourdomain.com` 宛てに件名と Markdown 本文を記載したメールを送信します。
6. 数秒後、独自ドメインのトップページを開くと記事が公開されていることを確認できます。

---

## 5. HTTP API リファレンス

### 記事の作成 (`POST /api/posts`)

- **Headers:**
  - `Authorization: Bearer <API_TOKEN>`（必須）
  - `Content-Type: application/json`（必須）
  - `Idempotency-Key: <string>`（任意・二重投稿防止用）
- **Body:**

```json
{
  "title": "記事タイトル",
  "body": "Markdown 本文",
  "slug": "optional-custom-slug"
}
```

- **レスポンス:**
  - `201 Created`: 新規作成成功
  - `200 OK`: 同一 `Idempotency-Key` の既存記事を返却（`"duplicated": true`）
  - `400 Bad Request`: `title` / `body` が空、または `slug` / JSON 形式が不正
  - `401 Unauthorized`: `API_TOKEN` 不一致または未指定
  - `409 Conflict`: 指定した `slug` が既に存在

### 記事の一覧・取得・編集・削除（要 `Authorization: Bearer <API_TOKEN>`）

- `GET /api/posts?limit=100`: 記事一覧（JSON）を取得
- `GET /api/posts/:slug`: 指定記事（JSON）を取得
- `PATCH /api/posts/:slug`: `{ "title"?: string, "body"?: string }` で記事を更新
- `DELETE /api/posts/:slug`: 指定記事を削除

---

## 6. ローカル管理アプリ（記事の編集・削除）

依存パッケージ不要のローカル Web 管理アプリ（`scripts/admin.mjs`）を同梱しています。`127.0.0.1` のみにバインドされるため外部公開されず、本番 Worker へ CORS 設定を開放せずに安全に記事の一覧・新規作成・編集・削除が行えます。

```bash
# 起動（デフォルト: http://127.0.0.1:8788）
npm run admin

# 環境変数で接続先とトークンを指定して起動することも可能です
MAILPRESS_URL=https://blog.yourdomain.com API_TOKEN=your-api-token npm run admin
```

ブラウザで `http://127.0.0.1:8788` を開き、ブログの URL と `API_TOKEN` を入力して「読み込み」を押すと記事の編集・削除ができます（`.dev.vars` に `MAILPRESS_URL` / `API_TOKEN` が書かれていれば自動で読み込みます）。

