// 管理者 → 生徒へのその場の通知（Cloudflare Worker 経由。worker/ 参照）
import { auth } from '../firebase';
import { markRemindedAt } from './db';

const API = (import.meta.env.VITE_PUSH_API_URL as string | undefined)?.replace(/\/$/, '');
export const remindAvailable = Boolean(API);

export const DEFAULT_REMIND = '今日の復習がまだ終わっていません。今から解こう！';

export interface RemindResult { uid: string; sent: number; failed: number; error?: string }

export async function sendRemind(uids: string[], body: string = DEFAULT_REMIND): Promise<RemindResult[]> {
  if (!API) throw new Error('通知サーバー（VITE_PUSH_API_URL）が未設定です');
  const token = await auth.currentUser!.getIdToken();
  const res = await fetch(`${API}/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ uids, title: '先生から', body, url: '/' }),
  });
  if (!res.ok) throw new Error(`送信に失敗しました (${res.status}) ${await res.text()}`);
  const { results } = (await res.json()) as { results: RemindResult[] };
  await Promise.all(results.filter((r) => r.sent > 0).map((r) => markRemindedAt(r.uid)));
  return results;
}
