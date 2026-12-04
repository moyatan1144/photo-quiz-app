import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { markAlertRead, watchAlerts, watchPresence, watchStudents } from '../lib/db';
import { todayJST } from '../lib/date';
import type { AdminAlert, Presence, UserDoc } from '../lib/types';

type Tab = 'students' | 'alerts' | 'live';
const LIVE_MS = 2 * 60 * 1000; // ハートビートがこれ以内なら「実施中」

export default function Admin() {
  const [tab, setTab] = useState<Tab>('students');
  const [students, setStudents] = useState<UserDoc[]>([]);
  const [presence, setPresence] = useState<Presence[]>([]);
  const [alerts, setAlerts] = useState<AdminAlert[]>([]);
  const [now, setNow] = useState(Date.now());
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
  const unread = alerts.filter((a) => !a.read).length;

  const rows = useMemo(() => students.map((s) => {
    const done = s.summary?.lastDoneDay === today;
    const due = s.summary?.nextDue && s.summary.nextDue <= today;
    return { s, done, due };
  }).sort((a, b) => Number(a.done) - Number(b.done) || a.s.displayName.localeCompare(b.s.displayName)), [students, today]);

  return (
    <div className="stack">
      <h1>管理者</h1>
      <div className="grid3">
        <div className="card stat"><b>{live.length}</b><span>実施中</span></div>
        <div className="card stat"><b>{rows.filter((r) => r.done).length}/{rows.length}</b><span>今日実施</span></div>
        <div className="card stat"><b className={unread ? 'ng' : ''}>{unread}</b><span>未読通知</span></div>
      </div>
      <div className="seg tabs">
        <button className={tab === 'students' ? 'on' : ''} onClick={() => setTab('students')}>生徒一覧</button>
        <button className={tab === 'alerts' ? 'on' : ''} onClick={() => setTab('alerts')}>通知{unread ? `(${unread})` : ''}</button>
        <button className={tab === 'live' ? 'on' : ''} onClick={() => setTab('live')}>実施中{live.length ? `(${live.length})` : ''}</button>
      </div>

      {tab === 'students' && (
        <ul className="list">
          {rows.map(({ s, done, due }) => (
            <li key={s.uid}>
              <Link to={`/admin/student/${s.uid}`} className="row between">
                <span>
                  {liveIds.has(s.uid) && <span className="dot live" title="実施中" />}
                  {s.displayName}
                  {!s.installed && <span className="tag gray">未インストール</span>}
                  {(s.fcmTokens?.length ?? 0) === 0 && <span className="tag gray">通知オフ</span>}
                </span>
                <span className="small">
                  {done ? <span className="ok">今日実施済</span> : due ? <span className="ng">未実施</span> : <span className="muted">予定なし</span>}
                  {s.summary?.weakCount ? <span className="muted"> 苦手{s.summary.weakCount}</span> : null}
                </span>
              </Link>
            </li>
          ))}
          {rows.length === 0 && <li className="muted">生徒がまだ登録していません</li>}
        </ul>
      )}

      {tab === 'alerts' && (
        <>
          {unread > 0 && <button className="link small" onClick={() => alerts.filter((a) => !a.read).forEach((a) => markAlertRead(a.id))}>すべて既読にする</button>}
          <ul className="list">
            {alerts.map((a) => (
              <li key={a.id} className={a.read ? 'muted' : 'unread'} onClick={() => !a.read && markAlertRead(a.id)}>
                <div className="row between">
                  <Link to={`/admin/student/${a.uid}`}><b>{a.name}</b></Link>
                  <span className="small muted">{a.day.slice(5).replace('-', '/')}</span>
                </div>
                <span className="small">
                  {a.kind === 'not_done' ? `復習が未実施です（${a.dueCount}セット）` : 'テストを途中で中断しました（画面移動）'}
                </span>
              </li>
            ))}
            {alerts.length === 0 && <li className="muted">通知はありません</li>}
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
    </div>
  );
}
