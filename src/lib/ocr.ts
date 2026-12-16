// 写真から一問一答の候補を抽出する（Gemini API 無料枠）
export interface Candidate {
  question: string;
  answer: string;
  /** 写真の中で間違えていた問題（×・赤ペンの訂正がある） */
  missed?: boolean;
}

const KEY = import.meta.env.VITE_GEMINI_API_KEY as string | undefined;
const MODEL = (import.meta.env.VITE_GEMINI_MODEL as string | undefined) || 'gemini-2.5-flash';

export const aiAvailable = Boolean(KEY);

const PROMPT = `この画像は、生徒が解いた問題（問題集・プリント・ノート・テストなど）の写真です。
写っている問題を読み取り、暗記用の一問一答（1つの問いに1つの短い答え）に変換してください。
- 答えは「正しい答え」を使う。赤ペンの訂正・丸つけ・解答欄・模範解答があればそれを優先し、×がついた生徒の誤答は使わない
- 写真に正しい答えが無ければ一般的に正しい答えを推定し、answer の末尾に「(推定)」と付ける
- ×・赤ペンの訂正など、生徒が間違えていた問題は "missed": true、それ以外は false
- 1つの問題に覚えることが複数あるときは、別々の一問一答に分ける
- 問題文は写真を見なくても答えられるように補う（「下線部①」「右の地図」などは、その内容を問題文に書き足す）
- 選択肢問題は選択肢を問題文に含める
- 図やグラフが無いと解けない問題、長い計算が必要な問題は除外する
- 答えは短く（語句・数値・記号）。漢字で書くものは漢字で
- 出力は JSON のみ：{"subject":"国語/数学/英語/理科/社会/その他 のどれか","items":[{"question":"...","answer":"...","missed":false}]}`;

export async function extractCandidates(dataUrl: string): Promise<{ subject: string; items: Candidate[] }> {
  if (!KEY) throw new Error('AIキーが未設定です（手入力で作成してください）');
  const [meta, b64] = dataUrl.split(',');
  const mime = meta.match(/data:(.*?);/)?.[1] ?? 'image/jpeg';
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': KEY },
    body: JSON.stringify({
      contents: [{ parts: [{ inline_data: { mime_type: mime, data: b64 } }, { text: PROMPT }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
    }),
  });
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
