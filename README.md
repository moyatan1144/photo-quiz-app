# 写真一問一答

問題を写真に撮る → AIが読み取り → 問題化したいものを選んで一問一答に → 間隔をあけて復習するスマホ向けWebアプリ（PWA）。
先生（管理者）は生徒の実施状況・未実施をリアルタイムで確認できます。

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
| 写真→問題 | Gemini API 無料枠（未設定なら手入力） |
| 公開 | Firebase Hosting |

Firebase は無料の Spark プランのままで動きます（Cloud Functions / Storage は使っていません）。

## セットアップ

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

### 6. 先生を管理者にする
先生が一度ログインしたあと：
```bash
FIREBASE_SERVICE_ACCOUNT="$(cat service-account.json)" node scripts/set-admin.mjs teacher@example.com
```
（Firestore コンソールで `users/{uid}.role` を `admin` に書き換えても可）

### 7. 数値の調整
Firestore に `config/app` ドキュメントを作ると既定値を上書きできます（`src/lib/config.ts` 参照）。
例：`{ "intervals": [1, 3, 7, 14, 30], "passRate": 0.7, "adminAlertHour": 21 }`

## 開発
```bash
npm test        # 復習スケジュール等の単体テスト
npm run build
```
