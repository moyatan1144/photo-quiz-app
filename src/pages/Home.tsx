import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth';
import { isActiveSet, listAttempts, listQuestions, listSets } from '../lib/db';
import { todayJST, weekdayOf } from '../lib/date';
import { isDue } from '../lib/srs';
import type { QuizSet } from '../lib/types';
import { isStandalone } from '../lib/pwa';
import { openInstallGuide } from '../components/InstallGuide';
import IntensityBadge from '../components/IntensityBadge';
import { MODES, dailyFinalDay, trialDaysLeft } from '../shared/modes.js';
import { DAY_BUDGET_MIN, isFullCheck, planDay, secPerQuestion } from '../shared/quiz.js';

const hhmm = (t: number) => new Date(t).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tokyo' });

const WD = ['日', '月', '火', '水', '木', '金', '土'];

export default function Home() {
  const { user, config } = useAuth();
  const [sets, setSets] = useState<QuizSet[] | null>(null);
  const [weeklyCount, setWeeklyCount] = useState(0);
  const [weakCount, setWeakCount] = useState(0);
  const [secPerQ, setSecPerQ] = useState<number | null>(null);
  const today = todayJST();

  useEffect(() => {
    if (!user) return;
    listSets(user.uid).then((all) => setSets(all.filter(isActiveSet)));
    listQuestions(user.uid).then((qs) => {
      setWeeklyCount(qs.filter((q) => q.missCount >= config.weeklyMinMiss).length);
      setWeakCount(qs.filter((q) => q.weak).length);
    });
    listAttempts(user.uid, 20).then((a) => setSecPerQ(secPerQuestion(a))).catch(() => setSecPerQ(secPerQuestion([])));
  }, [user, config]);

  if (!sets) return <p className="muted">読み込み中…</p>;
  const due = sets.filter((s) => isDue(s, today));
  const doneToday = sets.filter((s) => s.lastDoneDay === today);
  const upcoming = sets.filter((s) => !isDue(s, today)).slice(0, 5);
  const isWeeklyDay = weekdayOf(today) === config.weeklyDay;
  // 今日の量の目安：日頃用・テスト前用は30分くらい、受験用が入る日は60分まで。超えそうなら問題数を減らす（最終チェック・月1回は全部）
  const budget = due.some((s) => s.mode === 'exam') ? DAY_BUDGET_MIN.exam : DAY_BUDGET_MIN.normal;
  const plan = planDay(
    due.map((s) => ({ id: s.id, total: s.activeCount ?? 0, planned: s.nextCount, fixed: isFullCheck(s, today, config.dailyCycle) })),
    secPerQ ?? undefined, budget,
  );
  const linkOf = (s: QuizSet) => {
    const n = plan.counts[s.id];
    const usual = Math.min(s.activeCount ?? 0, s.nextCount || s.activeCount || 0);
    return `/test/review/${s.id}${plan.reduced && n && n < usual ? `?count=${n}` : ''}`;
  };

  return (
    <div className="stack">
      <header className="row between">
        <h1>今日の復習</h1>
        {!isStandalone() && <button className="chip" onClick={openInstallGuide}>＋ホーム画面に追加</button>}
      </header>

      {user && user.role !== 'trial' && <Link to="/calendar"><IntensityBadge user={user} /></Link>}

      {user?.role === 'trial' && (
        <p className="notice small">🎟 体験中（あと{trialDaysLeft(user)}日）。使えるのは「撮影 → テスト前（1週間）」の復習です。ほかの画面は見るだけです。</p>
      )}

      {isWeeklyDay && weeklyCount > 0 && user?.role !== 'trial' && (
        <Link to="/setup/weekly" className="card accent">
          <b>今週のまとめテスト</b>
          <span>2回以上ミスした問題 {weeklyCount}問 から出題</span>
        </Link>
      )}

      {due.length === 0 ? (
        <div className="card">
          <p>{doneToday.length > 0 ? `今日の復習は完了！（${doneToday.length}セット）🎉` : '今日の復習はありません。'}</p>
          <Link to="/capture" className="btn primary">問題を撮影して追加</Link>
        </div>
      ) : (
        <>
          <p className="muted">
            残り {due.length} セット・<b>だいたい{plan.minutes}分</b>
            {plan.reduced && <span className="small">（目安の{plan.budget}分に収まるよう問題数を調整しました）</span>}
          </p>
          {due.map((s) => (
            <Link key={s.id} to={linkOf(s)} className="card set">
              <div>
                <span className={`tag mode-${s.mode || 'daily'}`}>{MODES[s.mode || 'daily'].short}</span>
                <span className="tag">{s.subject || '未分類'}</span>
                <b>{s.title}</b>
              </div>
              <span className="muted small">
                {s.lastScore === null ? 'はじめての復習' : `前回 ${Math.round(s.lastScore * 100)}%`}
                {(s.mode || 'daily') === 'daily' && s.cycleStart && (dailyFinalDay(s, config.dailyCycle) === s.nextDue
                  ? <span>・<b>最終チェック</b></span>
                  : <span>・最終チェック {dailyFinalDay(s, config.dailyCycle)!.slice(5).replace('-', '/')}</span>)}
                <span>・{plan.counts[s.id]}問</span>
                {s.mode === 'exam' && s.monthly && <span>・<b>月1回の確認（8択）</b></span>}
                {s.mode === 'exam' && !s.monthly && s.cycleStart && (dailyFinalDay(s, config.dailyCycle) === s.nextDue
                  ? <span>・<b>最終チェック</b></span>
                  : <span>・最終チェック {dailyFinalDay(s, config.dailyCycle)!.slice(5).replace('-', '/')}</span>)}
                {s.mode === 'pretest' && s.testDay && s.cycleStart === s.testDay && <span>・<b>当日で覚える</b> {(s.stage || 0) + 1}回目{s.nextAt && s.nextAt > Date.now() ? `（${hhmm(s.nextAt)}ごろがおすすめ）` : ''}</span>}
                {s.mode === 'pretest' && s.testDay && s.cycleStart !== s.testDay && <span>・テストまで{Math.max(0, Math.round((Date.parse(s.testDay) - Date.parse(today)) / 864e5))}日</span>}
                {s.nextDue < today && <span className="error">（{s.nextDue.slice(5)}から未実施）</span>}
              </span>
            </Link>
          ))}
        </>
      )}

      {upcoming.length > 0 && (
        <section>
          <h2>これからの予定</h2>
          <ul className="list">
            {upcoming.map((s) => (
              <li key={s.id} className="row between">
                <span>{s.title}</span>
                <span className="muted small">{s.nextDue.slice(5).replace('-', '/')}（{WD[weekdayOf(s.nextDue)]}）</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Link to="/calendar" className="card row between"><span>📅 カレンダー・テストの予定</span><span className="muted">›</span></Link>
      <div className="grid2">
        <Link to="/setup/weekly" className="card small-card">まとめテスト<br /><b>{weeklyCount}問</b></Link>
        <Link to="/weak" className="card small-card">苦手リスト<br /><b>{weakCount}問</b></Link>
      </div>
    </div>
  );
}
