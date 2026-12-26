// 写真から一問一答の候補を抽出する（Gemini API 無料枠）
import { DISTRACTORS, DEFAULT_MODEL, FALLBACK_MODEL, buildOcrParts } from '../shared/ai.js';

export interface Candidate {
  question: string;
  answer: string;
  /** 4択のまちがい選択肢（AIが作る） */
  choices?: string[];
  /** 写真の中で間違えていた問題（×・赤ペンの訂正がある） */
  missed?: boolean;
}

export interface Section {
  title: string;
  items: Candidate[];
}

export interface Extracted {
  subject: string;
  sections: Section[];
  /** 解答欄が空欄で作らなかった問題の数 */
  blank: number;
  /** 英単語・漢字なので作らなかった問題の数 */
  excluded: number;
}

const KEY = import.meta.env.VITE_GEMINI_API_KEY as string | undefined;
const MODEL = (import.meta.env.VITE_GEMINI_MODEL as string | undefined) || DEFAULT_MODEL;

export const aiAvailable = Boolean(KEY);

/** data URL → { mime, data } */
const fromDataUrl = (dataUrl: string) => {
  const [meta, data] = dataUrl.split(',');
  return { mime: meta.match(/data:(.*?);/)?.[1] ?? 'image/jpeg', data };
};

/** 問題の写真（何枚でも）と解答の写真（何枚でも、無くてもよい）から、セクションごとの一問一答を作る */
export async function extractCandidates(problems: string[], answers: string[] = [], subject = ''): Promise<Extracted> {
  if (!KEY) throw new Error('AIキーが未設定です（手入力で作成してください）');
  const parts = buildOcrParts(problems.map(fromDataUrl), answers.map(fromDataUrl), subject);
  const body = JSON.stringify({
    contents: [{ parts }],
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
  return parseExtracted(text);
}

const toItem = (i: any): Candidate | null => {
  if (!i || typeof i.question !== 'string' || !i.question.trim()) return null;
  const choices = Array.isArray(i.choices) ? i.choices.map((c: any) => String(c).trim()).filter(Boolean).slice(0, DISTRACTORS) : [];
  return {
    question: String(i.question).trim(), answer: String(i.answer ?? '').trim(),
    ...(choices.length ? { choices } : {}), ...(i.missed === true ? { missed: true } : {}),
  };
};

/** AIの返事（JSON）を読む。古い形（items だけ）も1つのセクションとして読む */
export function parseExtracted(text: string): Extracted {
  const m = text.match(/\{[\s\S]*\}/);
  const empty = { subject: '', sections: [], blank: 0, excluded: 0 };
  if (!m) return empty;
  try {
    const obj = JSON.parse(m[0]);
    const raw = Array.isArray(obj.sections) ? obj.sections : Array.isArray(obj.items) ? [{ title: '', items: obj.items }] : [];
    // 解答欄が空欄の問題は作らない（AIの印 "blank": true を見てアプリで外す）
    // 英単語・漢字は扱わない（AIの印 "kind" を見てアプリで外す）
    let blank = 0;
    let excluded = 0;
    const sections: Section[] = raw
      .map((s: any, i: number) => ({
        title: typeof s?.title === 'string' && s.title.trim() ? s.title.trim() : `まとまり${i + 1}`,
        items: (Array.isArray(s?.items) ? s.items : [])
          .filter((it: any) => { if (it?.blank === true) { blank++; return false; } return true; })
          .filter((it: any) => { if (it?.kind === 'english_word' || it?.kind === 'kanji') { excluded++; return false; } return true; })
          .map(toItem).filter(Boolean) as Candidate[],
      }))
      .filter((s: Section) => s.items.length > 0);
    return {
      subject: typeof obj.subject === 'string' ? obj.subject : '',
      sections,
      blank: blank + Math.max(0, Math.round(Number(obj.blank) || 0)),
      excluded,
    };
  } catch {
    return empty;
  }
}
