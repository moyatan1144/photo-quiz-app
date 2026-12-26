import { useEffect, useState } from 'react';
import { useAuth } from '../auth';
import { listEvents, updateUser } from '../lib/db';
import { addDays, todayJST } from '../lib/date';
import { allowedModesOf, PRETEST_MAX_DAYS, studyModeOf } from '../shared/modes.js';
import { nextEvent as nextEv } from '../shared/levels.js';

const md = (d: string) => d.slice(5).replace('-', '/');

/**
 * 暗記モードのスイッチ（日常モード ⇔ テストモード）。
 * テストモードの間に登録した問題は「テスト前用」になり、テスト日に向けて詰めて回す。テスト日を過ぎたら日常モードに戻る
 */
export default function ModeSwitch() {
  const { user, reload } = useAuth();
  const today = todayJST();
  const [asking, setAsking] = useState(false);
  const [day, setDay] = useState(addDays(today, 7));
  const [suggest, setSuggest] = useState<{ title: string; start: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!user) return;
    listEvents(user.uid).then((evs) => {
      const ev = nextEv(evs, today);
      if (ev && ev.daysTo <= PRETEST_MAX_DAYS) { setSuggest({ title: ev.title, start: ev.start }); setDay(ev.start); }
    }).catch(() => {});
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!user) return null;

  const sm = studyModeOf(user, today);
  const isTrial = user.role === 'trial';
  const canTest = allowedModesOf(user).includes('pretest');
  const on = sm.mode === 'test';
  const left = sm.until ? Math.round((Date.parse(sm.until) - Date.parse(today)) / 864e5) : null;

  async function set(until: string | null) {
    setBusy(true);
    try { await updateUser(user!.uid, { testModeUntil: until } as any); await reload(); }
    finally { setBusy(false); setAsking(false); }
  }
  function toggle() {
    if (isTrial || busy) return;
    if (on) {
      if (confirm('日常モードに戻しますか？\nこれから登録する問題は「日頃用」（3週間のサイクル）になります。テストモードで登録した問題は、そのままテスト日まで回ります。')) set(null);
    } else setAsking(true);
  }

  return (
    <div className={`mode-switch ${on ? 'test' : 'daily'}`}>
      <div className="grow">
        <b>暗記モード：{on ? 'テストモード' : '日常モード'}</b>
        <div className="small">
          {isTrial ? '体験中はテストモード（1週間で覚える）です'
            : on ? `${md(sm.until!)}のテストまで${left === 0 ? '今日が当日' : `あと${left}日`}。登録した問題はテスト日に向けて詰めて回します`
              : canTest ? 'ふだんの3週間サイクル。テストが近づいたらテストモードに' : 'ふだんの3週間サイクル（テストモードは先生の許可が必要です）'}
        </div>
      </div>
      <button className={`switch ${on ? 'on' : ''}`} role="switch" aria-checked={on} aria-label="テストモード"
        disabled={isTrial || busy || (!on && !canTest)} onClick={toggle}><i /></button>

      {asking && (
        <div className="modal-bg" onClick={() => setAsking(false)}>
          <div className="modal stack" onClick={(e) => e.stopPropagation()}>
            <h2>テストモードにする</h2>
            <p className="small muted">テストモードの間に登録した問題は「テスト前用」になり、テスト日に向けて詰めて回します。テスト日を過ぎると日常モードに戻ります。</p>
            <span>テストはいつ？</span>
            <div className="chips">
              {suggest && <button type="button" className={day === suggest.start ? 'on' : ''} onClick={() => setDay(suggest.start)}>{suggest.title}（{md(suggest.start)}）</button>}
              {[0, 7, 14].map((n) => (
                <button key={n} type="button" className={day === addDays(today, n) ? 'on' : ''} onClick={() => setDay(addDays(today, n))}>
                  {n === 0 ? '今日（当日で覚える）' : `${n / 7}週間後`}
                </button>
              ))}
            </div>
            <label className="small">日付を選ぶ（今日〜2週間後）
              <input type="date" value={day} min={today} max={addDays(today, PRETEST_MAX_DAYS)} onChange={(e) => e.target.value && setDay(e.target.value)} />
            </label>
            <button className="btn primary big" disabled={busy} onClick={() => set(day < today ? today : day > addDays(today, PRETEST_MAX_DAYS) ? addDays(today, PRETEST_MAX_DAYS) : day)}>
              {md(day)}のテストに向けてテストモードにする
            </button>
            <button className="btn" onClick={() => setAsking(false)}>やめる</button>
          </div>
        </div>
      )}
    </div>
  );
}
