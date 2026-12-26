// 写真の読み取りを本物の AI で確かめる（アプリと同じ指示文・同じ送り方）
// 使い方: GEMINI_API_KEY=... node scripts/ai-check.mjs [モデル,モデル,...]
// 見本：scripts/fixtures/ocr-problem.jpg（解いた問題。1-(3)は空欄、2-(1)は間違い）と ocr-answer.jpg（解答）
import { readFileSync } from 'node:fs';
import { DEFAULT_MODEL, buildOcrParts } from '../src/shared/ai.js';

const key = process.env.GEMINI_API_KEY;
if (!key) { console.error('GEMINI_API_KEY がありません'); process.exit(1); }
const models = (process.argv[2] || DEFAULT_MODEL).split(',').map((s) => s.trim()).filter(Boolean);
const img = (name) => ({ mime: 'image/jpeg', data: readFileSync(new URL(`./fixtures/${name}`, import.meta.url)).toString('base64') });
// アプリと同じく問題の写真だけ（解答の写真は送らない）
const parts = buildOcrParts([img('ocr-problem.jpg')], []);
let ok = false;

for (const model of models) {
  const t = Date.now();
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    // キーに「ウェブサイトの制限」をかけていても通るように、アプリと同じ送り元を名乗る
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key, Referer: 'https://question-1answer.web.app/' },
    body: JSON.stringify({ contents: [{ parts }], generationConfig: { responseMimeType: 'application/json', temperature: 0.2 } }),
  });
  const sec = ((Date.now() - t) / 1000).toFixed(1);
  console.log(`\n== ${model}${model === DEFAULT_MODEL ? '（いまの既定）' : ''}：HTTP ${res.status}・${sec}秒`);
  const j = await res.json().catch(() => ({}));
  if (!res.ok) { console.log('  ', j.error?.status, (j.error?.message || '').slice(0, 200)); continue; }
  const text = j.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  try {
    const o = JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] ?? '');
    console.log(`  教科: ${o.subject}`);
    let n = 0;
    for (const s of o.sections ?? []) {
      console.log(`  ■ ${s.title}`);
      for (const i of s.items ?? []) {
        if (!i.blank) n++;
        console.log(`    ${i.blank ? '（空欄→作らない）' : i.missed ? '✗' : '・'} ${i.question} → ${i.answer}${i.blank ? '' : `　［まちがい選択肢: ${(i.choices || []).join('／')}］`}`);
      }
    }
    console.log(`  → 作る問題 ${n}問`);
    if (model === DEFAULT_MODEL && n > 0) ok = true;
  } catch { console.log('  JSON として読めない返事:', text.slice(0, 300)); }
}
process.exit(ok || !models.includes(DEFAULT_MODEL) ? 0 : 1);
