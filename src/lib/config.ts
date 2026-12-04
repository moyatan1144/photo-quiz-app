// 調整しやすいように数字はここに集約する（Firestore の config/app で上書き可能）
export interface AppConfig {
  /** 正解率がこれ以上なら次の段階へ（0〜1） */
  passRate: number;
  /** 段階ごとの次回までの日数。合格するたびに右へ進む。不合格なら先頭（翌日）へ戻る */
  intervals: number[];
  /** 累計ミスがこの回数に達した問題は苦手リストへ */
  weakThreshold: number;
  /** 1つの問題セットについて送る未実施通知の上限 */
  maxNotifyPerSet: number;
  /** 週末まとめテストの対象：累計ミスがこの回数以上 */
  weeklyMinMiss: number;
  /** 週末まとめテストを出す曜日（0=日〜6=土） */
  weeklyDay: number;
  /** 生徒への既定の通知時刻（JST, 時） */
  defaultNotifyHours: number[];
  /** この時刻（JST, 時）の時点で未実施なら管理者に通知をためる */
  adminAlertHour: number;
  /** タイムアタック時の1問あたり秒数 */
  timeAttackSecPerQuestion: number;
}

export const DEFAULT_CONFIG: AppConfig = {
  passRate: 0.7,
  intervals: [1, 3, 7, 14, 30],
  weakThreshold: 5,
  maxNotifyPerSet: 5,
  weeklyMinMiss: 2,
  weeklyDay: 0,
  defaultNotifyHours: [7, 19],
  adminAlertHour: 21,
  timeAttackSecPerQuestion: 20,
};
