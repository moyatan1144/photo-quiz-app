# 設計

## 全体
```
スマホ(PWA) ──── Firebase Auth / Firestore（リアルタイム）
   │  └─ 写真 → Gemini API（無料枠）→ 問題候補
   └─ Service Worker(sw.js) ← FCM Web Push ← GitHub Actions 毎時 scripts/notify.mjs
管理者画面 ── Firestore onSnapshot（presence / adminAlerts / users）
```
**無料運用のための判断**
- Cloud Functions と Cloud Storage は従量課金(Blaze)プランが必要 → 使わない
  - 定時処理は GitHub Actions の cron（private リポジトリでも月2000分無料、毎時実行で約500分）
  - 写真は 900px・JPEG 60% 程度に圧縮して Firestore に data URL で保存（1ドキュメント1MB制限内）
- Gemini キーはブラウザに置く（HTTPリファラー制限で保護）。利用が増えたら Blaze + Functions 経由に移す

## データ（Firestore）
| パス | 内容 |
|---|---|
| `users/{uid}` | 名前・メール・role(student/admin)・notifyHours・fcmTokens・installed・summary |
| `users/{uid}/sets/{id}` | 問題セット：title・subject・image・stage・nextDue(YYYY-MM-DD JST)・lastScore・notifyCount |
| `users/{uid}/questions/{id}` | setId・subject・question・answer・missCount・correctCount・weak |
| `users/{uid}/attempts/{id}` | 受験記録：type(review/weekly/weak)・score・durationSec・timeAttack・aborted・day |
| `presence/{uid}` | 実施中表示：status(testing/idle)・label・progress・heartbeat |
| `adminAlerts/{id}` | 管理者通知：kind(not_done/aborted)・day・dueCount・read |
| `config/app` | 調整値（間隔・合格ライン・閾値・時刻） |

日付はすべて日本時間の `YYYY-MM-DD` 文字列（端末の時刻設定の影響を受けない）。

## 復習スケジュール（`src/lib/srs.ts`）
- `intervals = [1, 3, 7, 14, 30]`、`stage` は今いる段階
- 作成：stage 0、nextDue = 今日+1
- 合格（≥ passRate）：stage+1（上限で止まる）、nextDue = 今日 + intervals[stage]
- 不合格：stage 0、nextDue = 今日+1
- 各問題：不正解で missCount+1、`missCount ≥ weakThreshold` で weak=true（一度入ったら出ない）

## テスト中の離脱検知（`src/pages/Test.tsx`）
- `visibilitychange`（hidden）・`pagehide`・`popstate`（戻る）で即終了 → 「最初から」画面
- `beforeunload` で再読み込み前に確認
- テスト中は下のタブバーを出さない
- 中断も受験記録（aborted）に残し、1問以上答えていたら管理者通知（kind: aborted）
- 実施中は presence を 20秒ごと＋回答ごとに更新。管理者画面は heartbeat が2分以内の人を「実施中」と表示

## 通知（`scripts/notify.mjs`、毎時）
1. 生徒ごとに nextDue ≤ 今日 の問題セットを数える
2. その生徒の通知時刻なら、notifyCount < 5 のセットがあれば通知（同じ時間に二重送信しない `lastPushKey`）。セットの notifyCount は1日1回だけ加算
3. 日曜（weeklyDay）は、まとめテスト未実施なら案内通知
4. adminAlertHour（21時）に未実施が残っていれば `adminAlerts/{uid}_{日付}` を作成し、管理者全員にまとめてプッシュ
5. 無効になった FCM トークンは削除

## iPhone の注意
- Web Push は iOS 16.4 以降、**ホーム画面に追加したアプリからのみ**。だから追加の誘導が重要
- 通知許可はボタン操作の中でしか出せない → 設定画面の「通知をオンにする」
- Google ログインはホーム画面アプリ内ではリダイレクト方式にしている（要実機確認）
