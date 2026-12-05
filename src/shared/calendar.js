// 4週間（28日）単位のカレンダー。今週の月曜日を先頭にして、前後へ28日ずつ切り替える
const addDays = (day, n) => {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** 今週の月曜から offset 期間（28日）ずらした28日分 */
export function fourWeekWindow(today, offset = 0) {
  const wd = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7; // 月=0
  const start = addDays(today, -wd + offset * 28);
  return Array.from({ length: 28 }, (_, i) => addDays(start, i));
}
