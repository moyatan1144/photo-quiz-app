// 写真の読み取りを本物の AI で確かめる（アプリと同じ指示文・同じ送り方）
// 使い方: GEMINI_API_KEY=... node scripts/ai-check.mjs [画像] [モデル,モデル,...]
import { readFileSync } from 'node:fs';
import { DEFAULT_MODEL, OCR_PROMPT } from '../src/shared/ai.js';

const key = process.env.GEMINI_API_KEY;
if (!key) { console.error('GEMINI_API_KEY がありません'); process.exit(1); }
const img = process.argv[2] || new URL('./fixtures/ocr-sample.jpg', import.meta.url).pathname;
const models = (process.argv[3] || DEFAULT_MODEL).split(',').map((s) => s.trim()).filter(Boolean);
const b64 = readFileSync(img).toString('base64');
let ok = false;

for (const model of models) {
  const t = Date.now();
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    // キーに「ウェブサイトの制限」をかけていても通るように、アプリと同じ送り元を名乗る
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key, Referer: 'https://question-1answer.web.app/' },
    body: JSON.stringify({
      contents: [{ parts: [{ inline_data: { mime_type: 'image/jpeg', data: b64 } }, { text: OCR_PROMPT }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
    }),
  });
  const sec = ((Date.now() - t) / 1000).toFixed(1);
  console.log(`\n== ${model}${model === DEFAULT_MODEL ? '（いまの既定）' : ''}：HTTP ${res.status}・${sec}秒`);
  const j = await res.json().catch(() => ({}));
  if (!res.ok) { console.log('  ', j.error?.status, (j.error?.message || '').slice(0, 200)); continue; }
  const text = j.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  try {
    const o = JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] ?? '');
    console.log('  教科:', o.subject);
    for (const i of o.items ?? []) console.log(`  ${i.missed ? '✗' : '・'} ${i.question} → ${i.answer}`);
    if (model === DEFAULT_MODEL && (o.items ?? []).length) ok = true;
  } catch { console.log('  JSON として読めない返事:', text.slice(0, 300)); }
}
process.exit(ok || !models.includes(DEFAULT_MODEL) ? 0 : 1);
