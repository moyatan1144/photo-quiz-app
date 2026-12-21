// AI（Gemini）の共通設定：アプリ（写真の読み取り）とスクリプト（強度の判断・確認）の両方から使う

/** 既定のモデル。Google 側で古いモデルが使えなくなったらここを変える */
export const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
/** 混み合って使えないとき（503 など）に代わりに使うモデル */
export const FALLBACK_MODEL = 'gemini-3-flash-preview';

/** 写真 → 4択の一問一答 の指示文（問題の写真と解答の写真を別々に渡す） */
export const OCR_PROMPT = `渡す画像は「問題の写真」（生徒が解いた問題集・プリント・ノート・テスト）と「解答の写真」（模範解答・別冊の答え）です。
どちらも複数枚のことがあり、それぞれ【問題の写真 n】【解答の写真 n】の見出しのあとに続きます。解答の写真が無いこともあります。
問題の写真に写っている問題を、暗記用の一問一答（1つの問いに1つの短い答え）にしてください。
- 問題ごとに、生徒の解答欄が空欄（何も書いていない）なら "blank": true、何か書いてあれば false（空欄の問題もいったん items に入れる。アプリ側で除外する）
- 答えは解答の写真の正しい答えを使う。解答の写真に無ければ、問題の写真の赤ペンの訂正、それも無ければ一般的に正しい答えを推定して answer の末尾に「(推定)」と付ける
- 生徒の答えが正しい答えと違う問題・×や赤ペンの訂正がある問題は "missed": true、それ以外は false（空欄の問題は false）
- ページの中の小単元・大問・見出しのまとまりごとに "sections" に分ける（見出しが無ければ「大問1」のように名付ける）。順番は写真のとおり
- 1つの問題に覚えることが複数あるときは、別々の一問一答に分ける
- 問題文は写真を見なくても答えられるように補う（「下線部①」「右の地図」などは、その内容を問題文に書き足す）
- 図やグラフが無いと解けない問題、長い計算が必要な問題は除外する
- 答えは短く（語句・数値・記号）。漢字で書くものは漢字で。別解があれば「/」で区切る
- 4択で出題するので、"choices" にまちがいの選択肢を3つ入れる。正しい答えと同じ種類で、まぎらわしいもの（同じ時代の人物・似た用語・近い数値など）。正しい答えや別解は入れない
- 出力は JSON のみ：{"subject":"国語/数学/英語/理科/社会/その他 のどれか","sections":[{"title":"...","items":[{"question":"...","answer":"...","choices":["...","...","..."],"missed":false,"blank":false}]}]}`;

/**
 * AI に送る中身（問題の写真・解答の写真・指示文）
 * problems / answers：{ mime, data(base64) } の配列
 */
export function buildOcrParts(problems, answers = []) {
  const img = (p) => ({ inline_data: { mime_type: p.mime || 'image/jpeg', data: p.data } });
  const parts = [];
  problems.forEach((p, i) => parts.push({ text: `【問題の写真 ${i + 1}】` }, img(p)));
  answers.forEach((p, i) => parts.push({ text: `【解答の写真 ${i + 1}】` }, img(p)));
  parts.push({ text: OCR_PROMPT });
  return parts;
}
