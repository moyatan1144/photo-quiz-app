// 写真から一問一答の候補を抽出する（Gemini API 無料枠）
export interface Candidate {
  question: string;
  answer: string;
}

const KEY = import.meta.env.VITE_GEMINI_API_KEY as string | undefined;
const MODEL = (import.meta.env.VITE_GEMINI_MODEL as string | undefined) || 'gemini-2.5-flash';

export const aiAvailable = Boolean(KEY);

const PROMPT = `この画像は学習用の問題集・ノート・プリントの写真です。
写っている問題をすべて読み取り、一問一答形式（1つの問いに1つの短い答え）に変換してください。
- 画像内に答えが書かれていればそれを使い、無ければ一般的に正しい答えを推定してください（推定した場合は answer の末尾に「(推定)」と付ける）
- 選択肢問題は選択肢を問題文に含めてください
- 図やグラフが必要で文字だけでは解けない問題は除外してください
- 出力は JSON のみ：{"subject":"推定した科目名","items":[{"question":"...","answer":"..."}]}`;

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
        .map((i: any) => ({ question: String(i.question).trim(), answer: String(i.answer ?? '').trim() })),
    };
  } catch {
    return { subject: '', items: [] };
  }
}
