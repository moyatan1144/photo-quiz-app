import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { isActiveSet, listAttempts, listSets } from '../lib/db';
import { remindAvailable, sendRemind } from '../lib/remind';
import { formatDuration, todayJST } from '../lib/date';
import type { Attempt, QuizSet, UserDoc } from '../lib/types';

const T = { review: '復習', weekly: 'まとめ', weak: '苦手' } as const;

export default function AdminStudent() {
  const { uid = '' } = useParams();
  const [u, setU] = useState<UserDoc | null>(null);
  const [sets, setSets] = useState<QuizSet[]>([]);
  const [atts, setAtts] = useState<Attempt[]>([]);
  const today = todayJST();
  const [info, setInfo] = useState('');

  useEffect(() => {
    getDoc(doc(db, 'users', uid)).then((s) => setU(s.data() as UserDoc));
    listSets(uid).then(setSets);
    listAttempts(uid).then(setAtts);
  }, [uid]);

  if (!u) return <p className="muted">読み込み中…</p>;
  const due = sets.filter((s) => isActiveSet(s) && s.nextDue <= today);
  return (
    <div className="stack">
      <Link to="/admin" className="link small">← 一覧へ</Link>
      <h1>{u.displayName}</h1>
      <p className="small muted">{u.email}・通知 {u.notifyHours?.join('時, ')}時・端末{u.fcmTokens?.length ?? 0}台</p>
      {(u.fcmTokens?.length ?? 0) > 0 && remindAvailable && (
        <button className="btn" onClick={async () => {
          try { const [r] = await sendRemind([uid]); setInfo(r.sent ? '通知を送りました' : '届けられる端末がありません'); }
          catch (e: any) { setInfo(e.message); }
        }}>🔔 この生徒に通知を送る</button>
      )}
      {info && <p className="small">{info}</p>}
      <section className="card">
        <h2>今日の復習（{due.length}セット）</h2>
        <ul className="list">
          {due.map((s) => (
            <li key={s.id} className="row between">
              <span>{s.title}</span>
              <span className="small ng">{s.nextDue < today ? `${s.nextDue.slice(5)}から未実施` : '未実施'}</span>
            </li>
          ))}
          {due.length === 0 && <li className="ok">すべて完了</li>}
        </ul>
      </section>
      <section className="card">
        <h2>実施履歴</h2>
        <ul className="list">
          {atts.map((a) => (
            <li key={a.id} className="row between small">
              <span>{a.day.slice(5).replace('-', '/')} {T[a.type]}{a.timeAttack ? '（TA）' : ''}</span>
              <span>{a.aborted ? <span className="ng">中断</span> : `${Math.round(a.score * 100)}% ${a.correct}/${a.total}`}　{formatDuration(a.durationSec)}</span>
            </li>
          ))}
          {atts.length === 0 && <li className="muted">まだありません</li>}
        </ul>
      </section>
      <section className="card">
        <h2>問題セット（{sets.length}）</h2>
        <ul className="list">
          {sets.map((s) => (
            <li key={s.id} className="row between small">
              <span>{s.subject}・{s.title}</span>
              <span className="muted">次回 {s.nextDue.slice(5)}{s.lastScore !== null ? ` 前回${Math.round(s.lastScore * 100)}%` : ''}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
