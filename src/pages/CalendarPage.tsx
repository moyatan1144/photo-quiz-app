import { useState } from 'react';
import { useAuth } from '../auth';
import FourWeekCalendar from '../components/FourWeekCalendar';
import EventsEditor from '../components/EventsEditor';
import IntensityBadge from '../components/IntensityBadge';

export default function CalendarPage() {
  const { user } = useAuth();
  const [k, setK] = useState(0);
  if (!user) return null;
  return (
    <div className="stack">
      <h1>カレンダー</h1>
      <IntensityBadge user={user} />
      <FourWeekCalendar uid={user.uid} reloadKey={k} />
      <section className="card stack">
        <h2>テスト・入試の予定</h2>
        <p className="small muted">テスト2週間前から自動で暗記モードが強くなります。</p>
        <EventsEditor uid={user.uid} by="student" onChange={() => setK(k + 1)} />
      </section>
    </div>
  );
}
