import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { getClassroom, markAlertRead, watchAlerts, watchPresence, watchStudents } from '../lib/db';
import { todayJST } from '../lib/date';
import { DEFAULT_REMIND, remindAvailable, sendRemind } from '../lib/remind';
import type { AdminAlert, Presence, UserDoc } from '../lib/types';
import { useAuth } from '../auth';
import ClassroomMembers from '../components/ClassroomMembers';
import { DEFAULT_SCORE } from '../shared/score.js';

export function ScoreBadge({ score, threshold }: { score?: number | null; threshold: number }) {
  if (score === null || score === undefined) return <span className="score-badge none" title="まだ評価できるデータがありません">－</span>;
  return <span className={`score-badge ${score < threshold ? 'low' : ''}`}>{score}</span>;
}

type Tab = 'undone' | 'low' | 'live' | 'students' | 'aborted' | 'staff';
const LIVE_MS = 2 * 60 * 1000; // ハートビートがこれ以内なら「実施中」

function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
}
const hhmm = (t: number) => new Date(t).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
const sameDay = (t?: number) => !!t && todayJST(t) === todayJST();

/** 1つの教室の画面。教室・講師は自分の教室、管理者はどの教室も開ける（base は詳細ページへのリンクの頭） */
export default function Admin({ cid, base }: { cid: string; base: string }) {
  const [tab, setTab] = useState<Tab>('undone');
  const [students, setStudents] = useState<UserDoc[]>([]);
  const [presence, setPresence] = useState<Presence[]>([]);
  const [alerts, setAlerts] = useState<AdminAlert[]>([]);
  const [now, setNow] = useState(Date.now());
  const [msg, setMsg] = useState(DEFAULT_REMIND);
  const [sending, setSending] = useState<string | null>(null);
  const [info, setInfo] = useState('');
  const today = todayJST();
  const { config, readOnly, isAdmin, isOwner } = useAuth();
  const [name, setName] = useState('');
  useEffect(() => { getClassroom(cid).then((c) => setName(c?.name ?? '')).catch(() => {}); }, [cid]);
  const canSend = remindAvailable && !readOnly;
  const threshold: number = (config as any).score?.threshold ?? DEFAULT_SCORE.threshold;

  useEffect(() => {
    const u1 = watchStudents(cid, setStudents);
    const u2 = watchPresence(cid, setPresence);
    const u3 = watchAlerts(cid, setAlerts);
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => { u1(); u2(); u3(); clearInterval(t); };
  }, [cid]);

  const live = presence.filter((p) => p.status === 'testing' && now - p.heartbeat < LIVE_MS);
  const liveIds = new Set(live.map((p) => p.uid));
  const unreadAborts = alerts.filter((a) => !a.read).length;

  // 未実施＝苦手以外の復習が今日以前に残っている生徒
  const undone = useMemo(() => students
    .filter((s) => s.summary?.nextDue && s.summary.nextDue <= today)
    .map((s) => ({ s, late: daysBetween(s.summary!.nextDue!, today) }))
    .sort((a, b) => b.late - a.late || a.s.displayName.localeCompare(b.s.displayName)), [students, today]);
  const low = useMemo(() => students
    .filter((s) => typeof s.score === 'number' && s.score < threshold)
    .sort((a, b) => (a.score ?? 0) - (b.score ?? 0)), [students, threshold]);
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
      {isOwner && <Link to="/owner" className="link small">← 教室一覧へ</Link>}
      <h1>{name || '教室'}{readOnly && <span className="tag gray">講師・見るだけ</span>}</h1>
      <p className="small muted">実施中 {live.length}人・要注意はスコア{threshold}点未満</p>
      <div className="grid3">
        <div className="card stat"><b className={undone.length ? 'ng' : 'ok'}>{undone.length}</b><span>未実施</span></div>
        <div className="card stat"><b className={low.length ? 'ng' : 'ok'}>{low.length}</b><span>要注意</span></div>
        <div className="card stat"><b>{doneToday}/{students.length}</b><span>今日実施</span></div>
      </div>
      <div className="seg tabs">
        <button className={tab === 'undone' ? 'on' : ''} onClick={() => setTab('undone')}>未実施{undone.length ? `(${undone.length})` : ''}</button>
        <button className={tab === 'low' ? 'on' : ''} onClick={() => setTab('low')}>要注意{low.length ? `(${low.length})` : ''}</button>
        <button className={tab === 'live' ? 'on' : ''} onClick={() => setTab('live')}>実施中{live.length ? `(${live.length})` : ''}</button>
        <button className={tab === 'students' ? 'on' : ''} onClick={() => setTab('students')}>全生徒</button>
        <button className={tab === 'aborted' ? 'on' : ''} onClick={() => setTab('aborted')}>記録{unreadAborts ? `(${unreadAborts})` : ''}</button>
        {isAdmin && <button className={tab === 'staff' ? 'on' : ''} onClick={() => setTab('staff')}>アカウント</button>}
      </div>

      {tab === 'undone' && (
        <>
          {!remindAvailable && !readOnly && <p className="small error">通知ボタンを使うには通知サーバーの設定が必要です（README 参照）。</p>}
          {undone.length > 0 && !readOnly && (
            <div className="card stack">
              <label>送る文面<textarea rows={2} value={msg} onChange={(e) => setMsg(e.target.value)} /></label>
              <button className="btn primary" disabled={!canSend || sending !== null}
                onClick={() => remind(undone.filter(({ s }) => canNotify(s)).map(({ s }) => s.uid), 'all')}>
                {sending === 'all' ? '送信中…' : `未実施の全員に通知（${undone.filter(({ s }) => canNotify(s)).length}人）`}
              </button>
            </div>
          )}
          {info && <p className="small">{info}</p>}
          <ul className="list">
            {undone.map(({ s, late }) => (
              <li key={s.uid} className="row between">
                <Link to={`${base}/student/${s.uid}`} className="grow">
                  <span>
                    {liveIds.has(s.uid) && <span className="dot live" title="実施中" />}
                    <ScoreBadge score={s.score} threshold={threshold} /> <b>{s.displayName}</b><br />
                    <span className="small ng">{late === 0 ? '今日の分が未実施' : `${late}日前から未実施`}</span>
                    {sameDay(s.lastRemindedAt) && <span className="small muted">・{hhmm(s.lastRemindedAt!)} 通知済</span>}
                  </span>
                </Link>
                {readOnly ? null : canNotify(s) ? (
                  <button className="btn small-btn" disabled={!canSend || sending !== null} onClick={() => remind([s.uid], s.uid)}>
                    {sending === s.uid ? '送信中' : '🔔 通知'}
                  </button>
                ) : <span className="tag gray">{s.installed ? '通知オフ' : '未インストール'}</span>}
              </li>
            ))}
            {undone.length === 0 && <li className="ok">全員、今日の復習が終わっています 🎉</li>}
          </ul>
        </>
      )}

      {tab === 'low' && (
        <>
          <p className="small muted">直近14日の実施スコアが{threshold}点を下回った生徒です（毎日0時ごろ更新）。</p>
          <ul className="list">
            {low.map((s) => (
              <li key={s.uid} className="row between">
                <Link to={`${base}/student/${s.uid}`} className="grow">
                  <ScoreBadge score={s.score} threshold={threshold} /> <b>{s.displayName}</b>
                  <span className="small muted">　暗記Lv{s.intensity?.level ?? 3}</span>
                </Link>
                {canNotify(s) && !readOnly && (
                  <button className="btn small-btn" disabled={!canSend || sending !== null} onClick={() => remind([s.uid], s.uid)}>
                    {sending === s.uid ? '送信中' : '🔔 通知'}
                  </button>
                )}
              </li>
            ))}
            {low.length === 0 && <li className="ok">要注意の生徒はいません</li>}
          </ul>
        </>
      )}

      {tab === 'staff' && isAdmin && <ClassroomMembers cid={cid} />}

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
                <Link to={`${base}/student/${s.uid}`} className="row between">
                  <span>
                    {liveIds.has(s.uid) && <span className="dot live" />}
                    <ScoreBadge score={s.score} threshold={threshold} /> {s.displayName}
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
          <p className="small muted">テスト中の中断と、スコアが基準を下回ったときの記録です。</p>
          {unreadAborts > 0 && !readOnly && <button className="link small" onClick={() => alerts.filter((a) => !a.read).forEach((a) => markAlertRead(a.id))}>すべて既読にする</button>}
          <ul className="list">
            {alerts.map((a) => (
              <li key={a.id} className={a.read ? 'muted' : 'unread'} onClick={() => !a.read && !readOnly && markAlertRead(a.id)}>
                <div className="row between">
                  <Link to={`${base}/student/${a.uid}`}><b>{a.name}</b></Link>
                  <span className="small muted">{a.day.slice(5).replace('-', '/')} {hhmm(a.createdAt)}</span>
                </div>
                <span className="small">{a.kind === 'low_score' ? `実施スコアが${a.score}点に下がりました` : 'テストを途中で中断（画面移動）'}</span>
              </li>
            ))}
            {alerts.length === 0 && <li className="muted">記録はありません</li>}
          </ul>
        </>
      )}
    </div>
  );
}
