import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { markAlertRead, watchAlerts, watchPresence, watchStudents } from '../lib/db';
import { todayJST } from '../lib/date';
import { DEFAULT_REMIND, remindAvailable, sendRemind } from '../lib/remind';
import type { AdminAlert, Presence, UserDoc } from '../lib/types';

type Tab = 'undone' | 'live' | 'students' | 'aborted';
const LIVE_MS = 2 * 60 * 1000; // ハートビートがこれ以内なら「実施中」

function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
}
const hhmm = (t: number) => new Date(t).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
const sameDay = (t?: number) => !!t && todayJST(t) === todayJST();

export default function Admin() {
  const [tab, setTab] = useState<Tab>('undone');
  const [students, setStudents] = useState<UserDoc[]>([]);
  const [presence, setPresence] = useState<Presence[]>([]);
  const [alerts, setAlerts] = useState<AdminAlert[]>([]);
  const [now, setNow] = useState(Date.now());
  const [msg, setMsg] = useState(DEFAULT_REMIND);
  const [sending, setSending] = useState<string | null>(null);
  const [info, setInfo] = useState('');
  const today = todayJST();

  useEffect(() => {
    const u1 = watchStudents(setStudents);
    const u2 = watchPresence(setPresence);
    const u3 = watchAlerts(setAlerts);
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => { u1(); u2(); u3(); clearInterval(t); };
  }, []);

  const live = presence.filter((p) => p.status === 'testing' && now - p.heartbeat < LIVE_MS);
  const liveIds = new Set(live.map((p) => p.uid));
  const unreadAborts = alerts.filter((a) => !a.read).length;

  // 未実施＝苦手以外の復習が今日以前に残っている生徒
  const undone = useMemo(() => students
    .filter((s) => s.summary?.nextDue && s.summary.nextDue <= today)
    .map((s) => ({ s, late: daysBetween(s.summary!.nextDue!, today) }))
    .sort((a, b) => b.late - a.late || a.s.displayName.localeCompare(b.s.displayName)), [students, today]);
  const doneToday = students.filter((s) => s.summary?.lastDoneDay === today).length;

  async function remind(uids: string[], key: string) {
    if (!uids.length) return;
    setSending(key);
    setInfo('');
    try {
      const r = await sendRemind(uids, msg);
      const ok = r.filter((x) => x.sent > 0).length;
      const ng = r.length - ok;
      setInfo(`${ok}人に送信しました${ng ? `（${ng}人は通知オフ・端末未登録で届きません）` : ''}`);
    } catch (e: any) {
      setInfo(e.message);
    } finally {
      setSending(null);
    }
  }

  const canNotify = (s: UserDoc) => (s.fcmTokens?.length ?? 0) > 0;

  return (
    <div className="stack">
      <h1>教室</h1>
      <div className="grid3">
        <div className="card stat"><b className={undone.length ? 'ng' : 'ok'}>{undone.length}</b><span>未実施</span></div>
        <div className="card stat"><b>{live.length}</b><span>実施中</span></div>
        <div className="card stat"><b>{doneToday}/{students.length}</b><span>今日実施</span></div>
      </div>
      <div className="seg tabs">
        <button className={tab === 'undone' ? 'on' : ''} onClick={() => setTab('undone')}>未実施{undone.length ? `(${undone.length})` : ''}</button>
        <button className={tab === 'live' ? 'on' : ''} onClick={() => setTab('live')}>実施中{live.length ? `(${live.length})` : ''}</button>
        <button className={tab === 'students' ? 'on' : ''} onClick={() => setTab('students')}>全生徒</button>
        <button className={tab === 'aborted' ? 'on' : ''} onClick={() => setTab('aborted')}>中断{unreadAborts ? `(${unreadAborts})` : ''}</button>
      </div>

      {tab === 'undone' && (
        <>
          {!remindAvailable && <p className="small error">通知ボタンを使うには通知サーバーの設定が必要です（README 参照）。</p>}
          {undone.length > 0 && (
            <div className="card stack">
              <label>送る文面<textarea rows={2} value={msg} onChange={(e) => setMsg(e.target.value)} /></label>
              <button className="btn primary" disabled={!remindAvailable || sending !== null}
                onClick={() => remind(undone.filter(({ s }) => canNotify(s)).map(({ s }) => s.uid), 'all')}>
                {sending === 'all' ? '送信中…' : `未実施の全員に通知（${undone.filter(({ s }) => canNotify(s)).length}人）`}
              </button>
            </div>
          )}
          {info && <p className="small">{info}</p>}
          <ul className="list">
            {undone.map(({ s, late }) => (
              <li key={s.uid} className="row between">
                <Link to={`/admin/student/${s.uid}`} className="grow">
                  <span>
                    {liveIds.has(s.uid) && <span className="dot live" title="実施中" />}
                    <b>{s.displayName}</b><br />
                    <span className="small ng">{late === 0 ? '今日の分が未実施' : `${late}日前から未実施`}</span>
                    {sameDay(s.lastRemindedAt) && <span className="small muted">・{hhmm(s.lastRemindedAt!)} 通知済</span>}
                  </span>
                </Link>
                {canNotify(s) ? (
                  <button className="btn small-btn" disabled={!remindAvailable || sending !== null} onClick={() => remind([s.uid], s.uid)}>
                    {sending === s.uid ? '送信中' : '🔔 通知'}
                  </button>
                ) : <span className="tag gray">{s.installed ? '通知オフ' : '未インストール'}</span>}
              </li>
            ))}
            {undone.length === 0 && <li className="ok">全員、今日の復習が終わっています 🎉</li>}
          </ul>
        </>
      )}

      {tab === 'live' && (
        <ul className="list">
          {live.map((p) => (
            <li key={p.uid} className="row between">
              <span><span className="dot live" />{p.name}</span>
              <span className="small">{p.label}　{p.progress}　{p.startedAt ? `${Math.floor((now - p.startedAt) / 60000)}分経過` : ''}</span>
            </li>
          ))}
          {live.length === 0 && <li className="muted">いま実施中の生徒はいません</li>}
        </ul>
      )}

      {tab === 'students' && (
        <ul className="list">
          {[...students].sort((a, b) => a.displayName.localeCompare(b.displayName)).map((s) => {
            const done = s.summary?.lastDoneDay === today;
            const due = s.summary?.nextDue && s.summary.nextDue <= today;
            return (
              <li key={s.uid}>
                <Link to={`/admin/student/${s.uid}`} className="row between">
                  <span>
                    {liveIds.has(s.uid) && <span className="dot live" />}
                    {s.displayName}
                    {!s.installed && <span className="tag gray">未インストール</span>}
                    {!canNotify(s) && <span className="tag gray">通知オフ</span>}
                  </span>
                  <span className="small">
                    {due ? <span className="ng">未実施</span> : done ? <span className="ok">今日実施済</span> : <span className="muted">今日は予定なし</span>}
                    {s.summary?.weakCount ? <span className="muted"> 苦手{s.summary.weakCount}</span> : null}
                  </span>
                </Link>
              </li>
            );
          })}
          {students.length === 0 && <li className="muted">生徒がまだ登録していません</li>}
        </ul>
      )}

      {tab === 'aborted' && (
        <>
          <p className="small muted">テスト中に画面を移動して中断した記録です。</p>
          {unreadAborts > 0 && <button className="link small" onClick={() => alerts.filter((a) => !a.read).forEach((a) => markAlertRead(a.id))}>すべて既読にする</button>}
          <ul className="list">
            {alerts.map((a) => (
              <li key={a.id} className={a.read ? 'muted' : 'unread'} onClick={() => !a.read && markAlertRead(a.id)}>
                <div className="row between">
                  <Link to={`/admin/student/${a.uid}`}><b>{a.name}</b></Link>
                  <span className="small muted">{a.day.slice(5).replace('-', '/')} {hhmm(a.createdAt)}</span>
                </div>
              </li>
            ))}
            {alerts.length === 0 && <li className="muted">中断の記録はありません</li>}
          </ul>
        </>
      )}
    </div>
  );
}
