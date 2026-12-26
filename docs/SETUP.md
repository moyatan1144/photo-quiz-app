# セットアップ手順（コマンド不要版）

デプロイは GitHub Actions が自動で行います。ブラウザで設定するだけで使えます。

| 値 | 置き場所 | 秘密？ |
|---|---|---|
| Firebase ウェブ設定・VAPID 公開鍵・通知サーバーURL | `.env.production`（リポジトリにコミット） | いいえ（アプリに埋め込まれて公開される値） |
| サービスアカウント JSON | GitHub Secrets `FIREBASE_SERVICE_ACCOUNT` | **はい** |
| Gemini API キー（写真読み取り用） | GitHub Secrets `GEMINI_API_KEY` | はい（リファラー制限もかける） |
| Gemini API キー（毎日の強度判断用） | GitHub Secrets `GEMINI_SERVER_API_KEY` | はい（制限なしの別キー） |
| Cloudflare トークン・アカウントID | GitHub Secrets `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` | はい |

秘密の値はチャットやファイルに貼らず、GitHub の
**Settings → Secrets and variables → Actions → New repository secret** にだけ入れてください。

## ステップ1：Firebase プロジェクト
1. https://console.firebase.google.com →「プロジェクトを作成」（Google アナリティクスはオフで可）
2. **構築 → Authentication →「始める」** → ログイン方法で **メール/パスワード** と **Google** を有効化
3. **構築 → Firestore Database →「データベースの作成」** → ロケーション `asia-northeast1 (Tokyo)` → 本番環境モード
4. **プロジェクトの概要の横の⚙ → プロジェクトの設定 → 全般 → マイアプリ → ウェブ(</>)** でアプリを登録（Hosting のチェックは不要）
   → 表示される `firebaseConfig` の中身をコピー
5. 同じ設定画面の **Cloud Messaging → ウェブ構成 → ウェブプッシュ証明書 →「鍵ペアを生成」** → 鍵の文字列をコピー

## ステップ2：デプロイ用の鍵
1. 設定画面の **サービスアカウント →「新しい秘密鍵を生成」** → JSON ファイルがダウンロードされる
2. その JSON をテキストエディタで開き、中身全部を GitHub Secrets の `FIREBASE_SERVICE_ACCOUNT` に貼る
3. https://console.cloud.google.com/iam-admin/iam （同じプロジェクトを選択）で
   `firebase-adminsdk-…@…iam.gserviceaccount.com` の行の鉛筆 →「別のロールを追加」→ **Firebase 管理者**（Firebase Admin）→ 保存
   （Hosting とルールのデプロイに必要）
4. ダウンロードした JSON はパソコンから削除してよい（必要になれば再発行できる）

## ステップ3：公開
- `.env.production` に値が入って push されると自動でデプロイされる
- 公開URL：`https://<プロジェクトID>.web.app`

## ステップ4：管理者・教室・生徒
Authentication → Sign-in method で **メール/パスワード** と **Google** を有効にしておく。

1. **管理者**（教室を管理する大元）：`/owner` を開いてメール or Google でログイン
   - 以前からの教室アカウント（`role: admin` で教室の指定なし）はそのまま管理者になる
   - 新しく管理者を作るときは、一度 `/owner` でログインしてから Firestore の `users/{uid}` を作り `role: owner` にする（または `node scripts/set-admin.mjs メール`）
2. 管理者が `/owner` で **教室を作る** → 教室を開いて「アカウント」タブに3つのコードが出る
   - 教室用コード：教室のアカウント（見る＋操作）
   - 講師用コード：講師（見るだけ）
   - 生徒用コード：生徒
3. **教室**：`/classroom` でログイン → 教室用コード（講師は講師用コード）と名前を入れる
4. **生徒**：`/` でログイン → 生徒用コードと名前を入れる
5. 以前に登録した生徒・講師は、管理者の「教室の一覧」の下「まだ教室に入っていない人」で教室を選ぶ

## 入口（URL）— ログインはそれぞれ別
- 生徒用：`https://<プロジェクトID>.web.app/`
- 教室用：`https://<プロジェクトID>.web.app/classroom`（以前の `/admin` もこちらに入る）
- 管理者用：`https://<プロジェクトID>.web.app/owner`
- 体験用：`https://<プロジェクトID>.web.app/trial`（管理者ページの「体験会コード」で作ったコードを入れると、登録から7日間使える）

## ステップ5：AI読み取り（写真 → 一問一答）
1. https://aistudio.google.com/apikey でキー作成 → GitHub Secrets `GEMINI_API_KEY`（キーはチャットに貼らない）
   → GitHub の Actions →「アプリのデプロイ」→ Run workflow で作り直すと有効になる
2. https://console.cloud.google.com/apis/credentials でそのキーを開き、
   「アプリケーションの制限」→ ウェブサイト → `https://<プロジェクトID>.web.app/*` と `https://<プロジェクトID>.firebaseapp.com/*`

3. 動くかの確認：GitHub の Actions →「AI読み取りの確認（読むだけ）」→ Run workflow。見本写真の読み取り結果がログに出る
   - モデルは `src/shared/ai.js` の `DEFAULT_MODEL`（Google が古いモデルを終了したらここを変える）

### 強度のAI判断（任意）
3. もう1つキーを作り（制限はかけない）、GitHub Secrets `GEMINI_SERVER_API_KEY` に登録
   → 毎日0時ごろの集計で AI が暗記の強度を判断（無ければルールで判断）

## ステップ6：通知を毎時きっちり動かす・管理者の通知ボタン（Cloudflare）
GitHub の「毎時」は1日数回しか動かないことがあるため、Cloudflare の定時実行（無料・時刻どおり）が毎時0分に通知を起動します。
1. https://dash.cloudflare.com でアカウント作成（無料）
2. 右上アイコン → My Profile → API Tokens → Create Token →「Edit Cloudflare Workers」テンプレート → 作成
   → GitHub Secrets `CLOUDFLARE_API_TOKEN`
3. Workers & Pages の画面右側の **Account ID** → GitHub Secrets `CLOUDFLARE_ACCOUNT_ID`
4. GitHub で通知を起動する鍵を作る：GitHub 右上アイコン → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token
   - Repository access：Only select repositories → `photo-quiz-app`
   - Permissions：**Actions：Read and write**（ほかは不要）
   - 期限は最長（1年）でよい。期限が切れると毎時の起動が止まるので作り直す
   → GitHub Secrets `NOTIFY_DISPATCH_TOKEN`
5. GitHub の Actions →「通知サーバーのデプロイ」→ Run workflow
6. できた URL（`https://photo-quiz-push.<名前>.workers.dev`）を `.env.production` の `VITE_PUSH_API_URL` に入れる

## ステップ7：定時通知
- ステップ2の `FIREBASE_SERVICE_ACCOUNT` があれば、毎時の通知が動く（ステップ6が無いと GitHub の都合で1日数回だけ）
- 生徒が選んだ時刻から4時間以内に「今日のやること」（復習が残っている・今日の撮影がまだ）を通知
