import { useEffect, useState } from 'react';
import { listDaily, listEvents, listSets, isActiveSet } from '../lib/db';
import { todayJST } from '../lib/date';
import { fourWeekWindow } from '../shared/calendar.js';
import type { DailyRecord, QuizSet, StudyEvent } from '../lib/types';

const WD = ['月', '火', '水', '木', '金', '土', '日'];

/** 4週間単位で切り替わるカレンダー（実施状況・復習予定・テスト週間/入試） */
export default function FourWeekCalendar({ uid, reloadKey = 0 }: { uid: string; reloadKey?: number }) {
  const today = todayJST();
  const [offset, setOffset] = useState(0);
  const [daily, setDaily] = useState<Record<string, DailyRecord>>({});
  const [sets, setSets] = useState<QuizSet[]>([]);
  const [events, setEvents] = useState<StudyEvent[]>([]);
  const days = fourWeekWindow(today, offset);

  useEffect(() => {
    listDaily(uid, days[0], days[27]).then((r) => setDaily(Object.fromEntries(r.map((d) => [d.day, d]))));
  }, [uid, offset]);
  useEffect(() => {
    listSets(uid).then((s) => setSets(s.filter(isActiveSet)));
    listEvents(uid).then(setEvents);
  }, [uid, reloadKey]);

  const dueOn = (d: string) => sets.filter((s) => (d === today ? s.nextDue <= today : s.nextDue === d)).length;
  const eventsOn = (d: string) => events.filter((e) => e.start <= d && d <= (e.end || e.start));
  const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;

  return (
    <div className="cal">
      <div className="row between">
        <button className="link" onClick={() => setOffset(offset - 1)}>◀ 前の4週</button>
        <button className="plain small center-text" onClick={() => setOffset(0)} title="今週に戻る"><b>{md(days[0])} 〜 {md(days[27])}</b>{offset !== 0 && <><br /><span className="link small">今週に戻る</span></>}</button>
        <button className="link" onClick={() => setOffset(offset + 1)}>次の4週 ▶</button>
      </div>
      <div className="cal-grid">
        {WD.map((w) => <div key={w} className="cal-wd">{w}</div>)}
        {days.map((d) => {
          const rec = daily[d];
          const evs = eventsOn(d);
          const past = d < today;
          let mark = '';
          let cls = '';
          if (past && rec && rec.dueSets > 0) {
            if (rec.doneSets >= rec.dueSets) { mark = '◎'; cls = 'ok'; }
            else if (rec.doneSets > 0) { mark = '△'; cls = 'mid'; }
            else { mark = '×'; cls = 'ng'; }
          } else if (past && rec && rec.sessions > 0) { mark = '○'; cls = 'ok'; }
          const due = d >= today ? dueOn(d) : 0;
          return (
            <div key={d} className={`cal-day ${d === today ? 'today' : ''} ${evs.some((e) => e.type === 'exam') ? 'exam' : evs.length ? 'test' : ''}`}>
              <span className="cal-num">{d.slice(8) === '01' || d === days[0] ? md(d) : Number(d.slice(8))}</span>
              {mark && <span className={`cal-mark ${cls}`}>{mark}</span>}
              {due > 0 && <span className="cal-due">{due}</span>}
              {evs.slice(0, 1).map((e) => <span key={e.id} className="cal-ev">{e.title}</span>)}
            </div>
          );
        })}
      </div>
      <p className="small muted cal-legend">◎全部実施 △一部 ×未実施 ○自主学習　<span className="cal-due">n</span> 復習予定　<span className="legend-test">テスト週間</span> <span className="legend-exam">入試</span></p>
    </div>
  );
}
