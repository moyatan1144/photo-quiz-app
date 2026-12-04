// 日付は日本時間の 'YYYY-MM-DD' 文字列で扱う（端末のタイムゾーンに左右されないように）
const JST_OFFSET = 9 * 60 * 60 * 1000;

export function todayJST(now: number = Date.now()): string {
  return new Date(now + JST_OFFSET).toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function weekdayOf(day: string): number {
  return new Date(day + 'T00:00:00Z').getUTCDay();
}

export function hourJST(now: number = Date.now()): number {
  return new Date(now + JST_OFFSET).getUTCHours();
}

export function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}
