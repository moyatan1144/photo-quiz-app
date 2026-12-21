// 1日1回の集計：前日の習慣データ → 実施スコア → 暗記強度の判断（AI/ルール）→ 要注意の通知
import { FieldValue } from 'firebase-admin/firestore';
import { db, messaging } from './admin.mjs';
import { computeScore, DEFAULT_SCORE } from '../src/shared/score.js';
import { levelOf, nextEvent, ruleLevel, rescheduleSet, DEFAULT_LEVEL } from '../src/shared/levels.js';
import { isActive } from '../src/shared/modes.js';
import { DEFAULT_MODEL } from '../src/shared/ai.js';

const JST = 9 * 3600 * 1000;
const dayOf = (t) => new Date(t + JST).toISOString().slice(0, 10);
const addDays = (day, n) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

export async function runDaily({ today, dry = false, force = false, log = console.log }) {
  const stateRef = db.doc('config/state');
  const state = (await stateRef.get()).data() || {};
  if (state.lastDaily === today && !force) { log('日次集計：今日は実施済み'); return; }
  const y = addDays(today, -1);
  const cfg = (await db.doc('config/app').get()).data() || {};
  const scoreOpt = { ...DEFAULT_SCORE, ...(cfg.score || {}) };
  log(`日次集計：${y} 分`);

  const students = (await db.collection('users').where('role', '==', 'student').get()).docs;
  const judgeInputs = [];
  const lowAlerts = [];

  for (const u of students) {
    const user = u.data();
    const ref = u.ref;
    const [attSnap, setSnap, weakSnap, evSnap] = await Promise.all([
      ref.collection('attempts').where('day', '==', y).get(),
      ref.collection('sets').get(),
      ref.collection('questions').where('weak', '==', true).get(),
      ref.collection('events').get(),
    ]);
    const atts = attSnap.docs.map((d) => d.data());
    const allSets = setSnap.docs.map((d) => ({ id: d.id, ref: d.ref, ...d.data() }));
    // 前日時点で復習対象だったセット（覚えた・苦手だけ・期間が終わったテスト前用を除く）
    const sets = allSets.filter((s) => isActive(s, y));

    // テスト前用：テスト日が終わったら消す（問題も、まとめテスト・苦手から外す）
    const expired = allSets.filter((s) => s.mode === 'pretest' && !s.archived && s.testDay && s.testDay < today);
    if (expired.length && !dry) {
      for (const s of expired) {
        const qs = await ref.collection('questions').where('setId', '==', s.id).get();
        const b = db.batch();
        b.update(s.ref, { archived: true, archivedAt: today });
        qs.docs.forEach((q) => b.update(q.ref, { archived: true }));
        await b.commit();
      }
    }
    if (expired.length) log(`  テスト前用 ${expired.length}セットを終了`);
    // 未実施判定用の要約を今日時点で引き直す
    const activeToday = allSets.filter((s) => isActive({ ...s, archived: s.archived || expired.includes(s) }, today));
    const nextDueToday = activeToday.map((s) => s.nextDue).sort()[0] ?? null;
    if (!dry) await ref.update({ 'summary.nextDue': nextDueToday });
    const ok = atts.filter((a) => !a.aborted);
    const doneSetIds = new Set(ok.filter((a) => a.type === 'review' && a.setId).map((a) => a.setId));
    const overdueAtEnd = sets.filter((s) => s.nextDue <= y).length;
    const answered = ok.reduce((s, a) => s + (a.total || 0), 0);
    const correct = ok.reduce((s, a) => s + (a.correct || 0), 0);
    const level = user.intensity?.level ?? DEFAULT_LEVEL;
    const rec = {
      day: y,
      dueSets: doneSetIds.size + overdueAtEnd,
      doneSets: doneSetIds.size,
      sessions: ok.length,
      aborted: atts.length - ok.length,
      answered, correct,
      accuracy: answered ? Math.round((correct / answered) * 1000) / 1000 : null,
      studySec: atts.reduce((s, a) => s + (a.durationSec || 0), 0),
      studyHours: [...new Set(atts.map((a) => new Date((a.startedAt || 0) + JST).getUTCHours()))].sort((a, b) => a - b),
      overdueSets: overdueAtEnd,
      weakCount: weakSnap.size,
      level,
      score: null,
    };

    // 直近 n 日（今回分を含む）でスコア計算
    const histSnap = await ref.collection('daily').where('day', '>=', addDays(y, -(scoreOpt.days - 1))).where('day', '<', y).get();
    const hist = histSnap.docs.map((d) => d.data()).concat([rec]);
    const { score, parts } = computeScore(hist, overdueAtEnd, scoreOpt);
    rec.score = score;
    const answered14 = hist.reduce((s, d) => s + (d.answered || 0), 0);
    const correct14 = hist.reduce((s, d) => s + (d.correct || 0), 0);

    if (!dry) {
      await ref.collection('daily').doc(y).set(rec);
      await ref.update({ score, scoreDay: y, scoreParts: parts });
    }
    log(`- ${user.displayName}: ${rec.doneSets}/${rec.dueSets}セット スコア${score ?? '－'}`);

    // 基準を下回った日に管理者へ
    const prev = user.score;
    if (score !== null && score < scoreOpt.threshold && (prev === null || prev === undefined || prev >= scoreOpt.threshold)) {
      lowAlerts.push({ uid: u.id, name: user.displayName, score, classroomId: user.classroomId || '' });
    }

    const events = evSnap.docs.map((d) => d.data());
    const ev = nextEvent(events, today);
    judgeInputs.push({
      uid: u.id, ref, user, sets: activeToday,
      features: {
        name: user.displayName,
        currentLevel: level,
        score,
        scoreParts: parts,
        accuracy: answered14 ? Math.round((correct14 / answered14) * 100) / 100 : null,
        studyDays14: hist.filter((d) => (d.sessions || 0) > 0).length,
        overdueSets: overdueAtEnd,
        weakCount: weakSnap.size,
        totalSets: sets.length,
        daysToEvent: ev ? ev.daysTo : null,
        eventTitle: ev ? ev.title : '',
        eventType: ev ? ev.type : null,
        targetScore: ev?.targetScore ?? null,
      },
    });
  }

  // ---- 暗記強度の判断 ----
  const ai = await judgeWithAI(judgeInputs.map((j) => ({ id: j.uid, ...j.features })), log);
  for (const j of judgeInputs) {
    const rule = ruleLevel(j.features);
    const pick = ai[j.uid] ? { ...ai[j.uid], source: 'ai' } : { ...rule, source: 'rule' };
    // AI が極端な判断をしても、テスト直前（5日以内）は4未満にしない
    if (j.features.daysToEvent !== null && j.features.daysToEvent <= 5 && pick.level < 4) pick.level = 4;
    const cur = j.user.intensity;
    const locked = cur?.source === 'admin' && cur.lockedUntil && cur.lockedUntil >= today;
    if (!dry) await j.ref.update({ aiSuggestion: { level: pick.level, reason: pick.reason, day: today, source: pick.source } });
    if (locked) { log(`  ${j.features.name}: 管理者固定中（提案 Lv${pick.level}）`); continue; }
    const prevLevel = cur?.level ?? DEFAULT_LEVEL;
    if (cur && prevLevel === pick.level) continue;
    log(`  ${j.features.name}: Lv${prevLevel} → Lv${pick.level}（${pick.source}）${pick.reason}`);
    if (dry) continue;
    await j.ref.update({ intensity: { level: pick.level, source: pick.source, reason: pick.reason, decidedAt: Date.now(), lockedUntil: null } });
    await j.ref.collection('intensityLog').add({
      at: Date.now(), day: today, level: pick.level, prevLevel: cur ? prevLevel : null, source: pick.source,
      reason: pick.reason, lockedUntil: null, features: j.features,
    });
    // 問題セットの次回日を新しい強度で引き直す
    const intervals = levelOf(cfg.levels, pick.level).intervals;
    const batch = db.batch();
    let changed = 0;
    for (const s of j.sets) {
      const nd = rescheduleSet(s, intervals, today, dayOf(s.createdAt || Date.now()));
      if (nd !== s.nextDue) { batch.update(s.ref, { nextDue: nd }); changed++; }
    }
    if (changed) await batch.commit();
  }

  // ---- 要注意の通知（管理者へ） ----
  if (lowAlerts.length && !dry) {
    for (const a of lowAlerts) {
      await db.doc(`adminAlerts/low_${a.uid}_${today}`).set({
        uid: a.uid, name: a.name, day: today, kind: 'low_score', score: a.score, dueCount: 0, createdAt: Date.now(), read: false,
        classroomId: a.classroomId,
      });
    }
    // 管理者（owner と以前の教室アカウント）には全員分、教室（admin）には自分の教室の分だけ
    const admins = (await db.collection('users').where('role', 'in', ['admin', 'owner']).get()).docs;
    for (const ad of admins) {
      const me = ad.data();
      const isOwner = me.role === 'owner' || !me.classroomId;
      const mine = isOwner ? lowAlerts : lowAlerts.filter((a) => a.classroomId === me.classroomId);
      const tokens = me.fcmTokens || [];
      if (!tokens.length || !mine.length) continue;
      const body = mine.map((a) => `${a.name}(${a.score}点)`).slice(0, 5).join('、') + (mine.length > 5 ? ` ほか${mine.length - 5}人` : '');
      const r = await messaging.sendEachForMulticast({
        tokens, data: { title: `要注意 ${mine.length}人`, body: `実施スコアが基準を下回りました：${body}`, url: isOwner ? '/owner' : '/classroom', tag: 'low' },
        webpush: { headers: { Urgency: 'high' } },
      });
      const dead = r.responses.map((x, i) => (!x.success && /not-registered|invalid-argument/.test(x.error?.code ?? '') ? tokens[i] : null)).filter(Boolean);
      if (dead.length) await ad.ref.update({ fcmTokens: FieldValue.arrayRemove(...dead) });
    }
  }
  log(`要注意 ${lowAlerts.length}人`);
  if (!dry) await stateRef.set({ lastDaily: today, lastDailyAt: Date.now() }, { merge: true });
}

/** Gemini でまとめて判断。キーが無い・失敗したら空（ルールで判断） */
async function judgeWithAI(students, log) {
  const key = process.env.GEMINI_SERVER_API_KEY;
  if (!key || !students.length) return {};
  const model = process.env.GEMINI_MODEL || DEFAULT_MODEL;
  const out = {};
  const prompt = (list) => `あなたは塾の学習コーチです。一問一答アプリで復習している生徒ごとに、明日からの「暗記の強度」を1〜5で決めてください。
強度の意味：1=ゆったり(習慣づくり優先) 2=やや軽め 3=標準 4=テスト前(2週間前〜) 5=直前(5日前〜)
判断材料：currentLevel(今の強度), score(直近14日の実施スコア0-100、null=データ不足), accuracy(正答率), studyDays14(14日中の学習日数),
overdueSets(未実施のたまり), weakCount(苦手問題数), daysToEvent(次のテスト/入試までの日数、null=予定なし), targetScore(目標点)
方針：テスト・入試が近いほど強く。サボりが多い生徒に急に負荷を上げすぎない。目標点が高く正答率が低ければ強める。理由は生徒にも見せるので前向きな日本語で40字以内。
出力はJSONのみ：{"results":[{"id":"...","level":3,"reason":"..."}]}
生徒データ：${JSON.stringify(list)}`;
  for (let i = 0; i < students.length; i += 20) {
    const chunk = students.slice(i, i + 20);
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt(chunk) }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.2 } }),
      });
      if (!res.ok) { log(`AI判断失敗 ${res.status}（ルールで判断）`); continue; }
      const j = await res.json();
      const text = j.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
      const parsed = JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] || '{}');
      for (const r of parsed.results || []) {
        const lv = Math.round(Number(r.level));
        if (r.id && lv >= 1 && lv <= 5) out[r.id] = { level: lv, reason: String(r.reason || '').slice(0, 80) };
      }
    } catch (e) {
      log(`AI判断エラー：${e.message}（ルールで判断）`);
    }
  }
  return out;
}
