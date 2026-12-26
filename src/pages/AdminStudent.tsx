import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../auth';
import {
  isActiveSet, listAttempts, listQuestions, listDaily, listEvents, listIntensityLog, listSets, setIntensityByAdmin, unlockIntensity,
} from '../lib/db';
import { addDays, formatDuration, todayJST } from '../lib/date';
import { remindAvailable, sendRemind } from '../lib/remind';
import { LEVELS, levelOf, nextEvent } from '../shared/levels.js';
import { DEFAULT_SCORE } from '../shared/score.js';
import { MODES, allowedModesOf, isActive, studyModeOf } from '../shared/modes.js';
import { updateUser } from '../lib/db';
import FourWeekCalendar from '../components/FourWeekCalendar';
import EventsEditor from '../components/EventsEditor';
import { ScoreBadge } from './Admin';
import MemoryBadge, { MemoryCounts } from '../components/MemoryBadge';
import { levelCounts } from '../shared/memory.js';
import type { Attempt, Question, DailyRecord, IntensityLog, QuizSet, StudyEvent, UserDoc } from '../lib/types';

const T = { review: '復習', weekly: 'まとめ', weak: '苦手' } as const;
const SRC = { ai: 'AI', rule: '自動（ルール）', admin: '管理者' } as const;

export default function AdminStudent({ base }: { base: string }) {
  const { uid = '' } = useParams();
  const { config, readOnly } = useAuth();
  const threshold: number = (config as any).score?.threshold ?? DEFAULT_SCORE.threshold;
  const [u, setU] = useState<UserDoc | null>(null);
  const [sets, setSets] = useState<QuizSet[]>([]);
  const [atts, setAtts] = useState<Attempt[]>([]);
  const [daily, setDaily] = useState<DailyRecord[]>([]);
  const [logs, setLogs] = useState<IntensityLog[]>([]);
  const [events, setEvents] = useState<StudyEvent[]>([]);
  const [qs, setQs] = useState<Question[]>([]);
  const [info, setInfo] = useState('');
  const [k, setK] = useState(0);
  const today = todayJST();

  // 強度の手動設定フォーム
  const [lv, setLv] = useState(3);
  const [lockDays, setLockDays] = useState(14);
  const [why, setWhy] = useState('');
  const [saving, setSaving] = useState(false);

  async function load() {
    const snap = await getDoc(doc(db, 'users', uid));
    const user = { ...(snap.data() as UserDoc), uid };
    setU(user);
    setLv(user.intensity?.level ?? 3);
    listSets(uid).then(setSets);
    listAttempts(uid).then(setAtts);
    listDaily(uid, addDays(today, -59), today).then(setDaily);
    listIntensityLog(uid).then(setLogs);
    listEvents(uid).then(setEvents);
    listQuestions(uid).then(setQs);
  }
  useEffect(() => { load(); }, [uid]);

  if (!u) return <p className="muted">読み込み中…</p>;
  const due = sets.filter((s) => isActiveSet(s) && s.nextDue <= today);
  const cur = u.intensity?.level ?? 3;
  const locked = u.intensity?.source === 'admin' && u.intensity.lockedUntil && u.intensity.lockedUntil >= today;
  const ev = nextEvent(events, today);
  const last14 = daily.slice(-14);
  const fmt = (d: string) => d.slice(5).replace('-', '/');

  async function saveLevel() {
    setSaving(true);
    try {
      const until = lockDays > 0 ? addDays(today, lockDays) : null;
      await setIntensityByAdmin(uid, config as any, cur, lv, why || '管理者が調整', until);
      setWhy('');
      setInfo(`Lv${lv} に変更しました${until ? `（${fmt(until)}まで固定）` : ''}。復習予定も引き直しました。`);
      await load();
      setK(k + 1);
    } catch (e: any) {
      setInfo('保存に失敗しました：' + e.message);
    } finally {
      setSaving(false);
    }
  }

  function downloadCsv() {
    const head = ['日付', '予定セット', '実施セット', 'テスト回数', '中断', '解答数', '正解数', '正答率', '学習秒', '学習した時間帯', '未実施たまり', '苦手数', 'スコア', '強度'];
    const rows = daily.map((d) => [d.day, d.dueSets, d.doneSets, d.sessions, d.aborted, d.answered, d.correct,
      d.accuracy === null ? '' : Math.round(d.accuracy * 100), d.studySec, d.studyHours.join(' '), d.overdueSets, d.weakCount, d.score ?? '', d.level]);
    const csv = '﻿' + [head, ...rows].map((r) => r.join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `習慣データ_${u!.displayName}_${today}.csv`;
    a.click();
  }

  return (
    <div className="stack">
      <Link to={base} className="link small">← 一覧へ</Link>
      <h1><ScoreBadge score={u.score} threshold={threshold} /> {u.displayName}</h1>
      <p className="small muted">{u.email}・通知 {u.notifyHours?.join('時, ')}時・端末{u.fcmTokens?.length ?? 0}台</p>
      {(u.fcmTokens?.length ?? 0) > 0 && remindAvailable && !readOnly && (
        <button className="btn" onClick={async () => {
          try { const [r] = await sendRemind([uid]); setInfo(r.sent ? '通知を送りました' : '届けられる端末がありません'); }
          catch (e: any) { setInfo(e.message); }
        }}>🔔 この生徒に通知を送る</button>
      )}
      {info && <p className="small">{info}</p>}

      <section className="card stack">
        <h2>使えるモード</h2>
        {(() => {
          const sm = studyModeOf(u, todayJST());
          return <p className="small">いまの暗記モード：<b>{sm.mode === 'test' ? `テストモード（${sm.until ? sm.until.slice(5).replace('-', '/') + 'のテストまで' : '体験'}）` : '日常モード'}</b></p>;
        })()}
        {readOnly ? (
          <p className="small">{allowedModesOf(u).map((m: string) => (MODES as any)[m].label).join('・')}</p>
        ) : (
          <div className="seg">
            {(['daily', 'pretest', 'exam'] as const).map((m) => {
              const allowed: string[] = allowedModesOf(u);
              const on = allowed.includes(m);
              return (
                <button key={m} className={on ? 'on' : ''} onClick={async () => {
                  const next = on ? allowed.filter((x) => x !== m) : [...allowed, m];
                  if (!next.length) return alert('少なくとも1つは許可してください');
                  await updateUser(uid, { allowedModes: next as any });
                  await load();
                }}>{on ? '✓ ' : ''}{MODES[m].label}</button>
              );
            })}
          </div>
        )}
        <p className="small muted">生徒が問題を登録するときに選べるモードです（未設定は日頃用・テスト前用）。</p>
        <div className="grid3">
          {(['daily', 'pretest', 'exam'] as const).map((m) => {
            const list = sets.filter((x) => (x.mode || 'daily') === m);
            const act = list.filter((x) => isActive(x, today)).length;
            return (
              <div key={m} className="card stat">
                <b>{act}</b><span>{MODES[m].label}（復習中）</span>
                <span className="small muted">{m === 'daily' ? `覚えた ${list.filter((x) => x.graduated).length}` : m === 'pretest' ? `終了 ${list.length - act}` : `計 ${list.length}`}</span>
              </div>
            );
          })}
        </div>
      </section>

      <section className="card stack">
        <h2>暗記の評価（問題ごと・{qs.length}問）</h2>
        <p className="small muted">直近5回の結果から自動で判断（1=覚えた … 5=超苦手）。超苦手はアプリでは出さず、ノートで暗記に切り替えています。</p>
        <MemoryCounts counts={levelCounts(qs)} />
        {qs.some((q) => q.superWeak) && (
          <details>
            <summary>超苦手の問題（{qs.filter((q) => q.superWeak).length}問）</summary>
            <ol className="qlist">
              {qs.filter((q) => q.superWeak).map((q) => (
                <li key={q.id}><span className="tag">{q.subject}</span>{q.question}<br /><span className="answer">{q.answer}</span> <MemoryBadge q={q} /></li>
              ))}
            </ol>
          </details>
        )}
      </section>

      <section className="card stack">
        <h2>実施スコア（直近14日）</h2>
        {u.score === null || u.score === undefined ? <p className="small muted">まだ評価できるデータがありません（復習の予定がある日が出てくると計算されます）。</p> : (
          <p><b className={u.score < threshold ? 'ng' : 'ok'} style={{ fontSize: '1.6rem' }}>{u.score}点</b> <span className="small muted">基準 {threshold}点・{u.scoreDay ? `${fmt(u.scoreDay)}時点` : ''}</span></p>
        )}
        <div className="bars" title="日ごとのスコア">
          {last14.map((d) => (
            <div key={d.day} className={d.score === null ? 'none' : d.score < threshold ? 'low' : ''}
              style={{ height: `${d.score === null ? 4 : Math.max(4, d.score)}%` }} title={`${fmt(d.day)} ${d.score ?? '－'}点`} />
          ))}
        </div>
        <p className="small muted">スコア＝実施率50＋毎日続けたか20＋未実施のたまり15＋集中（中断の少なさ）15</p>
      </section>

      <section className="card stack">
        <h2>暗記の強度</h2>
        <p>いま <b>Lv{cur}「{levelOf((config as any).levels, cur).label}」</b>
          <span className="small muted">（{SRC[u.intensity?.source ?? 'rule']}{locked ? `・${fmt(u.intensity!.lockedUntil!)}まで固定` : ''}）</span><br />
          <span className="small">{u.intensity?.reason ?? '初期値'}</span></p>
        {u.aiSuggestion && (
          <p className="small notice">AIの提案（{fmt(u.aiSuggestion.day)}）：<b>Lv{u.aiSuggestion.level}</b> — {u.aiSuggestion.reason}</p>
        )}
        {ev && <p className="small muted">次の予定：{ev.title}（あと{ev.daysTo}日{ev.targetScore ? `・目標${ev.targetScore}点` : ''}）</p>}

        {!readOnly && (<>
        <fieldset className="seg">
          <legend>強度を調整</legend>
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} className={lv === n ? 'on' : ''} onClick={() => setLv(n)}>Lv{n}<br /><small>{(LEVELS as any)[n].label}</small></button>
          ))}
        </fieldset>
        <p className="small muted">{levelOf((config as any).levels, lv).note}（間隔 {levelOf((config as any).levels, lv).intervals.join('→')}日・合格{Math.round(levelOf((config as any).levels, lv).passRate * 100)}%）</p>
        <label>理由（記録に残ります）<input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="例：部活の大会で忙しいので一時的に軽く" /></label>
        <label>AIに変えさせない期間
          <select value={lockDays} onChange={(e) => setLockDays(Number(e.target.value))}>
            <option value={7}>1週間</option><option value={14}>2週間</option><option value={30}>1か月</option><option value={0}>固定しない（翌日からAIが判断）</option>
          </select>
        </label>
        <button className="btn primary" disabled={saving} onClick={saveLevel}>{saving ? '保存中…' : 'この強度にする'}</button>
        {locked && <button className="link small" onClick={async () => { await unlockIntensity(uid); await load(); }}>固定を外してAIの判断に戻す</button>}

        </>)}

        <h2>強度の変更履歴</h2>
        <ul className="list">
          {logs.map((l) => (
            <li key={l.id} className="small">
              {fmt(l.day)}　{l.prevLevel ? `Lv${l.prevLevel}→` : ''}<b>Lv{l.level}</b>（{SRC[l.source]}）<br />
              <span className="muted">{l.reason}</span>
            </li>
          ))}
          {logs.length === 0 && <li className="muted small">まだ変更はありません</li>}
        </ul>
      </section>

      <section className="card stack">
        <h2>カレンダー</h2>
        <FourWeekCalendar uid={uid} reloadKey={k} />
      </section>

      <section className="card stack">
        <h2>テスト・入試の予定</h2>
        <EventsEditor uid={uid} by="admin" readOnly={readOnly} onChange={() => { setK(k + 1); listEvents(uid).then(setEvents); }} />
      </section>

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

      <section className="card stack">
        <div className="row between"><h2>習慣データ</h2>{daily.length > 0 && <button className="link small" onClick={downloadCsv}>CSVで保存</button>}</div>
        <div className="scroll-x">
          <table className="habit">
            <thead><tr><th>日付</th><th>実施/予定</th><th>正答率</th><th>時間</th><th>時間帯</th><th>中断</th><th>点</th><th>Lv</th></tr></thead>
            <tbody>
              {[...daily].reverse().slice(0, 30).map((d) => (
                <tr key={d.day}>
                  <td>{fmt(d.day)}</td>
                  <td className={d.dueSets > 0 && d.doneSets < d.dueSets ? 'ng' : ''}>{d.doneSets}/{d.dueSets}</td>
                  <td>{d.accuracy === null ? '－' : `${Math.round(d.accuracy * 100)}%`}</td>
                  <td>{d.studySec ? formatDuration(d.studySec) : '－'}</td>
                  <td>{d.studyHours.length ? d.studyHours.map((h) => `${h}時`).join(' ') : '－'}</td>
                  <td>{d.aborted || ''}</td>
                  <td>{d.score ?? '－'}</td>
                  <td>{d.level}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {daily.length === 0 && <p className="small muted">毎日0時ごろに前日分が記録されます。</p>}
      </section>

      <section className="card">
        <h2>実施履歴</h2>
        <ul className="list">
          {atts.map((a) => (
            <li key={a.id} className="row between small">
              <span>{a.day.slice(5).replace('-', '/')} {T[a.type]}</span>
              <span>{a.aborted ? <span className="ng">中断</span> : a.marks ? `${Math.round(a.score * 100)}% ○${a.marks.o} △${a.marks.t} ×${a.marks.x}` : `${Math.round(a.score * 100)}% ${a.correct}/${a.total}`}　{formatDuration(a.durationSec)}</span>
            </li>
          ))}
          {atts.length === 0 && <li className="muted">まだありません</li>}
        </ul>
      </section>
    </div>
  );
}
