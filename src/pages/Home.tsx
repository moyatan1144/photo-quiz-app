import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth';
import { isActiveSet, listAttempts, listEvents, listQuestions, listSets } from '../lib/db';
import { todayJST, weekdayOf } from '../lib/date';
import { isDue } from '../lib/srs';
import type { Attempt, QuizSet, StudyEvent } from '../lib/types';
import { isStandalone } from '../lib/pwa';
import { openInstallGuide } from '../components/InstallGuide';
import ModeSwitch from '../components/ModeSwitch';
import { MODES, dailyFinalDay, trialDaysLeft } from '../shared/modes.js';
import { DAY_BUDGET_MIN, isFullCheck, planDay, secPerQuestion } from '../shared/quiz.js';

const hhmm = (t: number) => new Date(t).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tokyo' });

export default function Home() {
  const { user, config } = useAuth();
  const [sets, setSets] = useState<QuizSet[] | null>(null);
  const [weeklyCount, setWeeklyCount] = useState(0);
  const [attempts, setAttempts] = useState<Attempt[] | null>(null);
  const [events, setEvents] = useState<StudyEvent[] | null>(null);
  const [allSets, setAllSets] = useState<QuizSet[]>([]);
  const today = todayJST();

  useEffect(() => {
    if (!user) return;
    listSets(user.uid).then((all) => { setAllSets(all); setSets(all.filter(isActiveSet)); });
    listQuestions(user.uid).then((qs) => setWeeklyCount(qs.filter((q) => !q.superWeak && q.missCount >= config.weeklyMinMiss).length));
    listAttempts(user.uid, 30).then(setAttempts).catch(() => setAttempts([]));
    listEvents(user.uid).then(setEvents).catch(() => setEvents([]));
  }, [user, config]);

  if (!sets || !attempts || !events) return <p className="muted">読み込み中…</p>;
  const isTrial = user?.role === 'trial';
  const due = sets.filter((s) => isDue(s, today));
  const doneToday = allSets.filter((s) => s.lastDoneDay === today);
  const isWeeklyDay = weekdayOf(today) === config.weeklyDay;
  const secPerQ = secPerQuestion(attempts);
  // 掲示板：やることが終わったら消える
  const startOfToday = Date.parse(today + 'T00:00:00+09:00');
  const capturedToday = allSets.some((s) => s.createdAt >= startOfToday);
  const weeklyDone = attempts.some((a) => a.day === today && a.type === 'weekly' && !a.aborted);
  const showWeekly = !isTrial && isWeeklyDay && weeklyCount > 0 && !weeklyDone;
  const hasUpcomingTest = events.some((e) => (e.end || e.start) >= today);
  const showSchedule = !isTrial && !hasUpcomingTest;
  const showNotify = !(user?.fcmTokens?.length);
  const nothingLeft = due.length === 0 && capturedToday && !showWeekly && !showSchedule && !showNotify;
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
        <h1>お知らせ</h1>
        {!isStandalone() && <button className="chip" onClick={openInstallGuide}>＋ホーム画面に追加</button>}
      </header>

      <ModeSwitch />

      {user?.role === 'trial' && (
        <p className="notice small">🎟 体験中（あと{trialDaysLeft(user)}日）。使えるのは「撮影 → テスト前（1週間）」の復習です。ほかの画面は見るだけです。</p>
      )}

      {nothingLeft && (
        <div className="card center">
          <p>🎉 今日やることは全部終わりました！</p>
          {doneToday.length > 0 && <p className="small muted">復習 {doneToday.length}セット おつかれさま</p>}
        </div>
      )}

      {showWeekly && (
        <Link to="/setup/weekly" className="card accent notice-card">
          <b>📝 今週のまとめテスト</b>
          <span className="small">2回以上ミスした問題 {weeklyCount}問 から出題。やったら消えます</span>
        </Link>
      )}

      {!capturedToday && (
        <Link to="/capture" className="card notice-card">
          <b>📷 今日の問題を撮影しよう</b>
          <span className="small muted">解いた問題の写真を科目ごとに撮ると、AIが問題を作ります</span>
        </Link>
      )}

      {due.length === 0 ? null : (
        <>
          <p className="muted">
            復習 残り {due.length} セット・<b>だいたい{plan.minutes}分</b>（解いたら消えます）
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

      {showSchedule && (
        <Link to="/settings#events" className="card notice-card">
          <b>📅 次のテストの日程を入れよう</b>
          <span className="small muted">設定の「テストの日程」から。入れると、テスト前に復習が強くなります</span>
        </Link>
      )}

      {showNotify && (
        <Link to="/settings" className="card notice-card">
          <b>🔔 通知をオンにしよう</b>
          <span className="small muted">復習の時間をお知らせします（設定の「通知」から）</span>
        </Link>
      )}
    </div>
  );
}
