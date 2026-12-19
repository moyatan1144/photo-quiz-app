# 設計

## 全体
```
スマホ(PWA) ──── Firebase Auth / Firestore（リアルタイム）
   │  └─ 写真 → Gemini API（無料枠）→ 問題候補
   └─ Service Worker(sw.js) ← FCM Web Push ← GitHub Actions 毎時 scripts/notify.mjs
                                       ↑
管理者画面 ── 通知ボタン → Cloudflare Worker(worker/) ─┘
   └─ Firestore onSnapshot（users の summary / presence / adminAlerts）
```
**無料運用のための判断**
- Cloud Functions と Cloud Storage は従量課金(Blaze)プランが必要 → 使わない
  - 定時処理は GitHub Actions の cron（private リポジトリでも月2000分無料、毎時実行で約500分）
  - 写真は 900px・JPEG 60% 程度に圧縮して Firestore に data URL で保存（1ドキュメント1MB制限内）
- Gemini キーはブラウザに置く（HTTPリファラー制限で保護）。利用が増えたら Blaze + Functions 経由に移す
- 管理者ボタンからの即時通知は Cloudflare Workers 無料プラン（1日10万リクエスト、カード不要）。
  依存ライブラリなしで、Firebase のログイン確認（ID トークンの署名検証）→ 呼び出し元が admin か確認 → FCM 送信、を行う

## データ（Firestore）
| パス | 内容 |
|---|---|
| `users/{uid}` | 名前・メール・role(student/admin)・notifyHours・fcmTokens・installed・summary・lastRemindedAt |
| `users/{uid}/sets/{id}` | 問題セット：title・subject・image・stage・nextDue(YYYY-MM-DD JST)・lastScore・notifyCount・activeCount・mode(daily/pretest/exam)・testDay・graduated・archived |
| `users/{uid}/questions/{id}` | setId・subject・question・answer・missCount・correctCount・weak |
| `users/{uid}/attempts/{id}` | 受験記録：type(review/weekly/weak)・score・durationSec・timeAttack・aborted・day |
| `presence/{uid}` | 実施中表示：status(testing/idle)・label・progress・heartbeat |
| `adminAlerts/{id}` | テスト中断の記録：kind(aborted)・day・read |
| `users/{uid}/daily/{YYYY-MM-DD}` | 習慣データ（日次集計が作成、生徒は読むだけ） |
| `users/{uid}/events/{id}` | テスト週間・入試：type(test/exam)・title・start・end・targetScore |
| `users/{uid}/intensityLog/{id}` | 暗記強度の変更履歴：level・prevLevel・source(ai/rule/admin)・reason・判断材料 |
| `users/{uid}` の追加項目 | score・scoreDay・scoreParts・intensity{level,source,reason,lockedUntil}・aiSuggestion |
| `config/app` | 調整値（間隔・合格ライン・閾値・時刻・levels・score） |
| `config/state` | 日次集計の実行日 |

日付はすべて日本時間の `YYYY-MM-DD` 文字列（端末の時刻設定の影響を受けない）。

## 復習スケジュール（`src/lib/srs.ts`）
- `intervals = [1, 3, 7, 14, 30]`、`stage` は今いる段階
- 作成：stage 0、nextDue = 今日+1
- 合格（≥ passRate）：stage+1（上限で止まる）、nextDue = 今日 + intervals[stage]
- 不合格：stage 0、nextDue = 今日+1
- 各問題：不正解で missCount+1、`missCount ≥ weakThreshold` で weak=true（一度入ったら出ない）
- weak の問題は普段の復習に出さない。セットの `activeCount`（weak 以外の問題数）が 0 になったら復習リスト・通知の対象外
- 未実施判定：`users.summary.nextDue`（activeCount>0 のセットの最も早い nextDue）が今日以前。問題の登録・削除・テスト後に更新

## テスト中の離脱検知（`src/pages/Test.tsx`）
- `visibilitychange`（hidden）・`pagehide`・`popstate`（戻る）で即終了 → 「最初から」画面
- `beforeunload` で再読み込み前に確認
- テスト中は下のタブバーを出さない
- 中断も受験記録（aborted）に残し、1問以上答えていたら管理者通知（kind: aborted）
- 実施中は presence を 20秒ごと＋回答ごとに更新。管理者画面は heartbeat が2分以内の人を「実施中」と表示

## モード（`src/shared/modes.js`）
- `scheduleDaily`：日頃用。`cycleStart`（作成日）からの日数で決める。不合格→retry [1,3,5,8,12,16] の次、合格→+7日、`lastPass` が続けば最終日、最終日（+19）以降の回答で pass→graduated／fail→finalFailed（間違えた問題は weak）。`DEFAULT_DAILY_CYCLE` を `config/app.dailyCycle` で上書き
- `scheduleAfter`：モード別の次回予定（日頃用は scheduleDaily に回す）。受験用は最後の間隔で継続。テスト前用は [1,1,2,3] 日で testDay を超えない
- `isActive`：復習対象か（苦手だけ・覚えた・終了・テスト日を過ぎたテスト前用を除く）。アプリ・通知・日次集計で共通
- `allowedModesOf(user)`：生徒が登録できるモード。`users.allowedModes` がなければ日頃用・テスト前用。学年用の `availableModes` は残しているが今は使っていない
- 日次集計で testDay を過ぎたテスト前用を archived にし、その問題も archived（まとめ・苦手から除外）

## 暗記の評価（`src/shared/memory.js`）
- `recordAnswer`：1問の結果を反映。`recent`（直近5件）・`weak`・`weakMiss`（苦手に入ってからのミス）・`superWeak` を更新
- `memoryLevel`：5段階（superWeak→5、weak→4、直近3連続正解→1、正答率で2〜4）。記録がない古い問題は累計から
- `backToDigital`：超苦手 → 苦手リストに戻す
- テスト前用：`schedulePretest`（modes.js）。`pretestPlan(日数)` = [1,2,4,6,9,12] のうち期日より前＋期日

## 入口とログインの分離
- `src/firebase.ts`：URL が `/admin` で始まると Firebase アプリを `staff` という名前で起動。ログイン情報は アプリ名ごとに保存されるので、生徒用（既定の名前）と別になる
- 管理側のページはすべて `/admin` の下（`/admin/settings` など）。再読み込みしても管理用のログインのまま
- 管理用はマニフェストを `manifest-admin.webmanifest`（start_url `/admin`）に差し替え

## 教室コード
- `secrets/classCode`（{ code }）は管理者だけが読み書きできる
- 生徒の `users/{uid}` 作成はルールで `classCode == secrets/classCode.code` を確認（ルールの get() は読み取り権限と関係なく読める）。生徒の端末はコードを知らなくても照合できる
- アプリ側：`ensureUser` はユーザー情報がなければ null → `JoinClass` 画面 → `joinClass` で作成。拒否されたら「教室コードが違います」

## 権限（role）
- `student` 生徒／`admin` 教室アカウント（全操作）／`teacher` 講師（閲覧のみ）／`disabled` 停止した講師
- ルールの `isStaff()`（admin・teacher）は生徒データ・presence・adminAlerts を読める。書き込みは今までどおり admin だけ
- 講師の作成：管理者の画面で別の Firebase App インスタンスを使って Auth ユーザーを作り（管理者のログインが切り替わらないように）、`users/{uid}` に role teacher で保存。ルールで admin だけが role teacher の作成を許可
- 生徒は `allowedModes` を自分で変えられない

## 日次集計（`scripts/daily.mjs`、毎時スクリプトの中でその日最初の実行時に1回）
1. 前日の受験記録から習慣データを作成（予定セット＝前日に解いたセット＋前日終了時点の未実施）
2. 直近14日でスコア計算（`src/shared/score.js`）。基準を割った日は `adminAlerts`（kind: low_score）＋管理者にプッシュ
3. 判断材料（スコア・正答率・学習日数・たまり・苦手数・次のテスト/入試までの日数・目標点）を Gemini にまとめて送り、Lv1〜5 と理由を受け取る（20人ずつ）。キーが無い・失敗したらルール（`ruleLevel`）
4. 管理者が固定中なら `aiSuggestion` に記録するだけ。変わったら intensity 更新・履歴追加・問題セットの次回日を引き直し（`rescheduleSet`）
- 共通ロジックは `src/shared/*.js`（アプリとスクリプトの両方から読む）
- サーバー側の Gemini キーは `GEMINI_SERVER_API_KEY`（リファラー制限なし。ブラウザ用とは別に作る）

## 検証
- `npx firebase emulators:exec --only firestore --project demo-pqa "node scripts/emulator-check.mjs"`：日次集計
- `scripts/rules-check.mjs`：セキュリティルール（13項目）

## 通知
### 定時（`scripts/notify.mjs`、GitHub Actions 毎時）
1. 生徒の通知時刻なら、nextDue ≤ 今日・activeCount > 0・notifyCount < 5 の問題セットを数えて通知（同じ時間の二重送信は `lastPushKey` で防止）
2. 届けたら対象セットの notifyCount +1（テストを実施すると 0 に戻る）
3. 日曜（weeklyDay）は、まとめテスト未実施なら案内通知
4. 無効になった FCM トークンは削除

### 管理者から（`worker/`）
- `POST /send`（Authorization: Firebase ID トークン、body: `{uids, title, body}`）
- 呼び出し元の `users/{uid}.role == 'admin'` を Firestore REST で確認してから送信。無効トークンは削除
- 送信成功した生徒には `lastRemindedAt` を記録（未実施者リストに「◯時◯分 通知済」と表示）

## iPhone の注意
- Web Push は iOS 16.4 以降、**ホーム画面に追加したアプリからのみ**。だから追加の誘導が重要
- 通知許可はボタン操作の中でしか出せない → 設定画面の「通知をオンにする」
- Google ログインはホーム画面アプリ内ではリダイレクト方式にしている（要実機確認）
