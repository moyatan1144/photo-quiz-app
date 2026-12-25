// 「はじめての人」が先に入れたコードと名前を、ログイン（Google のリダイレクトを含む）が終わるまで覚えておく
import { ENTRY } from '../firebase';
import { normalizeClassCode } from './db';

const KEY = `pqa-pending-join-${ENTRY}`;
const TTL = 60 * 60e3; // 1時間で忘れる

export interface PendingJoin { code: string; name: string }

export function savePendingJoin(code: string, name: string) {
  localStorage.setItem(KEY, JSON.stringify({ code: normalizeClassCode(code), name: name.trim(), at: Date.now() }));
}
export function loadPendingJoin(): PendingJoin | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!v?.code || Date.now() - (v.at || 0) > TTL) return null;
    return { code: v.code, name: v.name || '' };
  } catch {
    return null;
  }
}
export const clearPendingJoin = () => localStorage.removeItem(KEY);

/** コードの形だけを見る（正しいかどうかはログインのあとに確かめる） */
export const looksLikeJoinCode = (s: string) => /^[A-Z0-9]{6}$/.test(normalizeClassCode(s));
