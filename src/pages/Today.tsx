import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth';
import { isActiveSet, listAttempts, listQuestions, listSets } from '../lib/db';
import { todayJST, weekdayOf } from '../lib/date';
import type { Attempt, QuizSet } from '../lib/types';
import { MODES } from '../shared/modes.js';
import { DAY_BUDGET_MIN, isFullCheck, planDay, secPerQuestion } from '../shared/quiz.js';

interface Todo { key: string; label: React.ReactNode; sub?: string; to?: string; done: boolean }

/** 今日のやること：やっていないことを上に一覧で（終わったものは下に ✓） */
export default function Today() {
  const { user, config } = useAuth();
  const [sets, setSets] = useState<QuizSet[] | null>(null);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [weeklyCount, setWeeklyCount] = useState(0);
  const today = todayJST();

  useEffect(() => {
    if (!user) return;
    listSets(user.uid).then(setSets);
    listAttempts(user.uid, 30).then(setAttempts).catch(() => setAttempts([]));
    listQuestions(user.uid).then((qs) => setWeeklyCount(qs.filter((q) => !q.superWeak && q.missCount >= config.weeklyMinMiss).length));
  }, [user, config]);

  if (!sets) return <p className="muted">読み込み中…</p>;

  const startOfToday = Date.parse(today + 'T00:00:00+09:00');
  const active = sets.filter(isActiveSet);
  const due = active.filter((s) => s.nextDue <= today);
  const doneSets = sets.filter((s) => s.lastDoneDay === today && !due.includes(s));
  const captured = sets.filter((s) => s.createdAt >= startOfToday);
  const budget = due.some((s) => s.mode === 'exam') ? DAY_BUDGET_MIN.exam : DAY_BUDGET_MIN.normal;
  const plan = planDay(
    due.map((s) => ({ id: s.id, total: s.activeCount ?? 0, planned: s.nextCount, fixed: isFullCheck(s, today, config.dailyCycle) })),
    secPerQuestion(attempts), budget,
  );
  const linkOf = (s: QuizSet) => {
    const n = plan.counts[s.id];
    const usual = Math.min(s.activeCount ?? 0, s.nextCount || s.activeCount || 0);
    return `/test/review/${s.id}${plan.reduced && n && n < usual ? `?count=${n}` : ''}`;
  };
  const isWeeklyDay = weekdayOf(today) === config.weeklyDay;
  const weeklyDone = attempts.some((a) => a.day === today && a.type === 'weekly' && !a.aborted);

  const todos: Todo[] = [
    ...due.map((s) => ({
      key: s.id, done: false, to: linkOf(s),
      label: <><span className={`tag mode-${s.mode || 'daily'}`}>{MODES[s.mode || 'daily'].short}</span>復習：{s.title}</>,
      sub: `${plan.counts[s.id]}問${isFullCheck(s, today, config.dailyCycle) ? (s.monthly ? '・月1回の確認（8択）' : '・最終チェック') : ''}${s.nextDue < today ? `・${s.nextDue.slice(5).replace('-', '/')}から未実施` : ''}`,
    })),
    {
      key: 'capture', done: captured.length > 0, to: '/capture',
      label: <>📷 今日の問題を撮影して登録</>,
      sub: captured.length ? `${captured.length}セット登録しました` : '解いた問題と答えの写真を撮ろう',
    },
    ...(isWeeklyDay && weeklyCount > 0 && user?.role !== 'trial' ? [{
      key: 'weekly', done: weeklyDone, to: '/setup/weekly',
      label: <>📝 今週のまとめテスト</>, sub: `2回以上ミスした問題 ${weeklyCount}問から`,
    }] : []),
    ...doneSets.map((s) => ({ key: 'd' + s.id, done: true, label: <>復習：{s.title}</>, sub: s.lastScore != null ? `${Math.round(s.lastScore * 100)}%` : '' })),
  ];
  const left = todos.filter((t) => !t.done);
  const finished = todos.filter((t) => t.done);

  return (
    <div className="stack">
      <h1>今日のやること</h1>
      <p className="muted">
        {left.length ? <>あと <b>{left.length}件</b>{due.length > 0 && <>・復習はだいたい<b>{plan.minutes}分</b></>}</> : '今日のやることは全部終わりました！🎉'}
      </p>
      <ul className="todo">
        {left.map((t) => (
          <li key={t.key}>
            <Link to={t.to!} className="card row between">
              <span className="row"><span className="check" aria-hidden>☐</span><span><b>{t.label}</b>{t.sub && <><br /><span className="small muted">{t.sub}</span></>}</span></span>
              <span className="muted">›</span>
            </Link>
          </li>
        ))}
      </ul>
      {finished.length > 0 && (
        <>
          <h2>終わったこと（{finished.length}）</h2>
          <ul className="todo done">
            {finished.map((t) => (
              <li key={t.key} className="card row">
                <span className="check ok" aria-hidden>✓</span><span>{t.label}{t.sub && <><br /><span className="small muted">{t.sub}</span></>}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
