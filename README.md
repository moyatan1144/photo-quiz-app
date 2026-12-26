# DEPTH（写真一問一答）

問題を写真に撮る → AIが読み取り → 問題化したいものを選んで一問一答に → 間隔をあけて復習するスマホ向けWebアプリ（PWA）。
教室アカウント（管理者）では、未実施の生徒の一覧・いま実施中の生徒をリアルタイムで確認し、ボタンひとつで生徒のスマホに通知を送れます。

- 要件：[docs/REQUIREMENTS.md](docs/REQUIREMENTS.md)
- 設計：[docs/DESIGN.md](docs/DESIGN.md)
- **進捗：[docs/PROGRESS.md](docs/PROGRESS.md)**

## 構成（すべて無料枠で運用できる構成）

| 役割 | 使うもの |
|---|---|
| 画面 | React + Vite（PWA：ホーム画面に追加して使う） |
| ログイン | Firebase Authentication（メール / Google） |
| データ | Cloud Firestore（写真も圧縮して保存） |
| スマホ通知 | Firebase Cloud Messaging（Web Push） |
| 定時通知 | GitHub Actions（毎時実行 → `scripts/notify.mjs`） |
| 管理者からの即時通知 | Cloudflare Workers 無料プラン（`worker/`、カード登録不要） |
| 写真→問題 | Gemini API 無料枠（未設定なら手入力） |
| 公開 | Firebase Hosting |

Firebase は無料の Spark プランのままで動きます（Cloud Functions / Storage は使っていません）。

## セットアップ

**コマンド不要の手順は [docs/SETUP.md](docs/SETUP.md)**（GitHub Actions が自動デプロイ）。以下は手元で動かす場合。

### 1. Firebase プロジェクト
1. https://console.firebase.google.com でプロジェクトを作成
2. **Authentication** → ログイン方法で「メール/パスワード」と「Google」を有効化
3. **Firestore Database** を作成（本番モード、リージョンは `asia-northeast1`）
4. **プロジェクトの設定 → マイアプリ** でウェブアプリを追加し、設定値を控える
5. **プロジェクトの設定 → Cloud Messaging → ウェブプッシュ証明書** で鍵ペアを生成（VAPID キー）
6. **プロジェクトの設定 → サービスアカウント** で「新しい秘密鍵を生成」（JSON。リポジトリには入れない）

### 2. Gemini API キー（任意・無料）
1. https://aistudio.google.com/apikey でキーを作成
2. Google Cloud コンソールの「認証情報」でこのキーに **HTTPリファラー制限**（公開URLと `localhost`）をかける
   ※ キーはブラウザに配られるため、制限は必須です
   ※ 無料枠では送った画像が Google のサービス改善に使われることがあります。個人情報が写らないよう注意

### 3. ローカルで起動
```bash
cp .env.example .env   # 値を記入
npm install
npm run dev
```

### 4. 公開
```bash
npm install -g firebase-tools
firebase login
firebase use --add      # 作ったプロジェクトを選ぶ
npm run build
firebase deploy         # Hosting と Firestore ルール
```
公開後、Authentication → 設定 → 承認済みドメイン に公開ドメインが入っているか確認。

### 5. 定時通知（GitHub Actions）
リポジトリの Settings → Secrets and variables → Actions に
`FIREBASE_SERVICE_ACCOUNT`（サービスアカウントJSONの中身そのまま）を登録。
`.github/workflows/notify.yml` が毎時動き、日本時間で判定して通知します。
Actions タブから手動実行（時刻指定・送信なしのドライラン）もできます。

### 6. 管理者・教室・生徒の登録
URL は3つに分かれていて、ログインもそれぞれ別です（メールアドレス／Google どちらでも可）。

| 立場 | URL | 登録のしかた |
|---|---|---|
| 管理者（教室を管理する大元） | `/owner` | 下のコマンドで指定 |
| 教室（講師＝見るだけ を含む） | `/classroom` | 管理者が発行した **教室用コード**／**講師用コード** を入力 |
| 生徒 | `/` | 教室の **生徒用コード** を入力 |

管理者にするアカウントで一度 `/owner` にログインしたあと：
```bash
FIREBASE_SERVICE_ACCOUNT="$(cat service-account.json)" node scripts/set-admin.mjs owner@example.com
```
（以前からの「教室アカウント」（`role: admin` で教室の指定なし）は、そのまま管理者として扱われます）
管理者は `/owner` で教室を作り、表示される3つのコードを教室・講師・生徒に渡します。

### 7. 管理者の「通知」ボタン（Cloudflare Workers・無料）
1. https://dash.cloudflare.com でアカウント作成（無料、カード不要）
2. `worker/wrangler.toml` の `FIREBASE_PROJECT_ID` と `ALLOWED_ORIGINS`（アプリの公開URL）を書き換え
3. デプロイ：
```bash
cd worker
```
```bash
npx wrangler login
```
```bash
npx wrangler secret put SERVICE_ACCOUNT
```
（サービスアカウントJSONの中身を貼り付け）
```bash
npx wrangler deploy
```
4. 表示された URL（`https://photo-quiz-push.<名前>.workers.dev`）を `.env` の `VITE_PUSH_API_URL` に入れて、アプリを再ビルド・デプロイ

Worker は「ログイン中の教室アカウントからのリクエストか」を確認してから送信します。

### 8. 数値の調整
Firestore に `config/app` ドキュメントを作ると既定値を上書きできます（`src/lib/config.ts` 参照）。
例：`{ "intervals": [1, 3, 7, 14, 30], "passRate": 0.7, "weakThreshold": 5, "maxNotifyPerSet": 5 }`

## 開発
```bash
npm test        # 復習スケジュール・通知サーバー等の単体テスト
npm run build
```
