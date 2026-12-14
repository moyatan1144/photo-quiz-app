import { useEffect, useState } from 'react';
import { addEvent, listEvents, removeEvent } from '../lib/db';
import { todayJST } from '../lib/date';
import type { StudyEvent } from '../lib/types';

/** テスト週間・入試日程の入力（生徒・管理者共通） */
export default function EventsEditor({ uid, by, onChange, readOnly = false }: { uid: string; by: 'student' | 'admin'; onChange?: () => void; readOnly?: boolean }) {
  const [events, setEvents] = useState<StudyEvent[]>([]);
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<'test' | 'exam'>('test');
  const [title, setTitle] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [target, setTarget] = useState('');
  const today = todayJST();
  const load = () => listEvents(uid).then(setEvents);
  useEffect(() => { load(); }, [uid]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!start || !title) return;
    await addEvent(uid, {
      type, title, start, end: type === 'exam' ? start : end || start,
      targetScore: target ? Number(target) : null, createdBy: by,
    });
    setTitle(''); setStart(''); setEnd(''); setTarget(''); setOpen(false);
    await load();
    onChange?.();
  }

  async function del(ev: StudyEvent) {
    if (!confirm(`「${ev.title}」を削除しますか？`)) return;
    await removeEvent(uid, ev.id);
    await load();
    onChange?.();
  }

  const fmt = (d: string) => d.slice(5).replace('-', '/');
  const upcoming = events.filter((e) => (e.end || e.start) >= today);
  const past = events.filter((e) => (e.end || e.start) < today);

  return (
    <div className="stack">
      <ul className="list">
        {upcoming.map((e) => (
          <li key={e.id} className="row between">
            <span>
              <span className={`tag ${e.type === 'exam' ? 'exam' : ''}`}>{e.type === 'exam' ? '入試' : 'テスト'}</span>
              <b>{e.title}</b><br />
              <span className="small muted">
                {e.type === 'exam' ? fmt(e.start) : `${fmt(e.start)}〜${fmt(e.end)}`}
                {e.targetScore ? `・目標${e.targetScore}点` : ''}
              </span>
            </span>
            {!readOnly && <button className="link small" onClick={() => del(e)}>削除</button>}
          </li>
        ))}
        {upcoming.length === 0 && <li className="muted small">予定はまだありません</li>}
      </ul>
      {past.length > 0 && <p className="small muted">終わった予定 {past.length}件</p>}

      {readOnly ? null : !open ? (
        <button className="btn" onClick={() => setOpen(true)}>＋ テスト・入試の予定を追加</button>
      ) : (
        <form className="card stack" onSubmit={add}>
          <div className="seg">
            <button type="button" className={type === 'test' ? 'on' : ''} onClick={() => setType('test')}>テスト週間</button>
            <button type="button" className={type === 'exam' ? 'on' : ''} onClick={() => setType('exam')}>入試（任意）</button>
          </div>
          <label>名前<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={type === 'test' ? '例：2学期期末テスト' : '例：○○高校 一般入試'} required /></label>
          <div className="grid2">
            <label>{type === 'test' ? '開始日' : '試験日'}<input type="date" value={start} onChange={(e) => setStart(e.target.value)} required /></label>
            {type === 'test' && <label>終了日<input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} /></label>}
          </div>
          <label>目標点（任意・100点満点）<input type="number" inputMode="numeric" min={0} max={100} value={target} onChange={(e) => setTarget(e.target.value)} /></label>
          <div className="row">
            <button className="btn primary">追加</button>
            <button type="button" className="link" onClick={() => setOpen(false)}>やめる</button>
          </div>
        </form>
      )}
    </div>
  );
}
