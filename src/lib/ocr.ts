// 写真から一問一答の候補を抽出する（Gemini API 無料枠）
export interface Candidate {
  question: string;
  answer: string;
  /** 写真の中で間違えていた問題（×・赤ペンの訂正がある） */
  missed?: boolean;
}

import { DEFAULT_MODEL, FALLBACK_MODEL, OCR_PROMPT } from '../shared/ai.js';

const KEY = import.meta.env.VITE_GEMINI_API_KEY as string | undefined;
const MODEL = (import.meta.env.VITE_GEMINI_MODEL as string | undefined) || DEFAULT_MODEL;

export const aiAvailable = Boolean(KEY);



export async function extractCandidates(dataUrl: string): Promise<{ subject: string; items: Candidate[] }> {
  if (!KEY) throw new Error('AIキーが未設定です（手入力で作成してください）');
  const [meta, b64] = dataUrl.split(',');
  const mime = meta.match(/data:(.*?);/)?.[1] ?? 'image/jpeg';
  const body = JSON.stringify({
    contents: [{ parts: [{ inline_data: { mime_type: mime, data: b64 } }, { text: OCR_PROMPT }] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
  });
  const call = (model: string) => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': KEY },
    body,
  });
  // 混み合っている（500番台）ときは少し待って1回やり直し、だめなら代わりのモデルで
  const busy = (r: Response) => r.status >= 500;
  let res = await call(MODEL);
  if (busy(res)) { await new Promise((r) => setTimeout(r, 2000)); res = await call(MODEL); }
  // 混み合っている・モデルが使えなくなった（404）ときは代わりのモデルで
  if ((busy(res) || res.status === 404) && MODEL !== FALLBACK_MODEL) res = await call(FALLBACK_MODEL);
  if (busy(res)) throw new Error('AIが混み合っています。少し時間をおくか手入力してください');
  if (res.status === 429) throw new Error('AIの無料枠の上限に達しました。少し時間をおくか手入力してください');
  if (res.status === 400 || res.status === 403) throw new Error(`AIのキーが使えません (${res.status})。先生に伝えてください。いまは手入力で作成できます`);
  if (!res.ok) throw new Error(`読み取りに失敗しました (${res.status})`);
  const json = await res.json();
  const text: string = json.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? '').join('') ?? '';
  return parseCandidates(text);
}

export function parseCandidates(text: string): { subject: string; items: Candidate[] } {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return { subject: '', items: [] };
  try {
    const obj = JSON.parse(m[0]);
    const items = Array.isArray(obj.items) ? obj.items : [];
    return {
      subject: typeof obj.subject === 'string' ? obj.subject : '',
      items: items
        .filter((i: any) => i && typeof i.question === 'string' && i.question.trim())
        .map((i: any) => ({ question: String(i.question).trim(), answer: String(i.answer ?? '').trim(), ...(i.missed === true ? { missed: true } : {}) })),
    };
  } catch {
    return { subject: '', items: [] };
  }
}
