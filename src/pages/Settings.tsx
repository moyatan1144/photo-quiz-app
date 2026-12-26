import { useEffect, useState } from 'react';
import { ROLE_LABEL, roleOf } from '../lib/roles';
import { useAuth } from '../auth';
import { updateUser } from '../lib/db';
import { enablePush, pushState, PushState } from '../lib/push';
import { isStandalone } from '../lib/pwa';
import { openInstallGuide } from '../components/InstallGuide';
import { Link } from 'react-router-dom';
import EventsEditor from '../components/EventsEditor';
import ModeSwitch from '../components/ModeSwitch';


const HOURS = Array.from({ length: 18 }, (_, i) => i + 5); // 5〜22時

export default function Settings() {
  const { user, logout, reload, classroomName } = useAuth();
  const [push, setPush] = useState<PushState>('default');
  const [hours, setHours] = useState<number[]>(user?.notifyHours ?? []);
  const [name, setName] = useState(user?.displayName ?? '');
  const [msg, setMsg] = useState('');

  useEffect(() => { pushState().then(setPush); }, []);
  // ホームの「テストの日程を入れよう」から来たときはその欄へ
  useEffect(() => {
    if (location.hash === '#events') setTimeout(() => document.getElementById('events')?.scrollIntoView({ behavior: 'smooth' }), 100);
  }, []);
  if (!user) return null;

  const toggleHour = (h: number) => setHours(hours.includes(h) ? hours.filter((x) => x !== h) : [...hours, h].sort((a, b) => a - b));
  const save = async () => {
    await updateUser(user.uid, { notifyHours: hours, displayName: name });
    await reload();
    setMsg('保存しました');
  };

  return (
    <div className="stack">
      <h1>設定</h1>

      <section className="card stack">
        <h2>通知</h2>
        {push === 'granted' && <p>✅ この端末で通知を受け取れます</p>}
        {push === 'need-install' && (
          <><p>iPhone で通知を受け取るには、先にホーム画面に追加してください。</p>
            <button className="btn" onClick={openInstallGuide}>ホーム画面への追加方法</button></>
        )}
        {push === 'denied' && <p className="error">通知がブロックされています。端末の設定 → 通知 からこのアプリを許可してください。</p>}
        {push === 'unsupported' && <p className="muted">このブラウザは通知に対応していません。</p>}
        {push === 'default' && (
          <button className="btn primary" onClick={async () => {
            try { setPush(await enablePush(user.uid)); } catch (e: any) { setMsg(`通知をオンにできませんでした（${e?.code ?? e?.message ?? e}）`); }
          }}>通知をオンにする</button>
        )}
        {user.role === 'student' && (
          <>
            <p className="small muted">復習が終わるまで、選んだ時刻に通知します。</p>
            <div className="hours">
              {HOURS.map((h) => (
                <button key={h} className={hours.includes(h) ? 'on' : ''} onClick={() => toggleHour(h)}>{h}:00</button>
              ))}
            </div>
          </>
        )}
      </section>

      {(user.role === 'student' || user.role === 'trial') && (
        <section className="card stack">
          <h2>暗記モード</h2>
          <ModeSwitch />
          <p className="small muted">テストが近づいたらテストモードに。テストモードの間に登録した問題は「テスト前用」（テスト日に向けて詰めて回す）、日常モードの間は「日頃用」（3週間のサイクル）になります。</p>
        </section>
      )}
      {(user.role === 'student' || user.role === 'trial') && (
        <section id="events" className="card stack">
          <h2>テストの日程</h2>
          <p className="small muted">定期テスト・入試の日を入れると、近づいたときに復習の強さを上げます。</p>
          <EventsEditor uid={user.uid} by="student" />
          <Link to="/calendar" className="row between small"><span>📅 カレンダーで見る</span><span className="muted">›</span></Link>

        </section>
      )}

      <section className="card stack">
        <h2>プロフィール</h2>
        <label>表示名<input value={name} onChange={(e) => setName(e.target.value)} /></label>
        <p className="small muted">{user.email}（{ROLE_LABEL[roleOf(user) ?? user.role]}{classroomName && `・${classroomName}`}）</p>
      </section>

      <button className="btn primary" onClick={save}>保存</button>
      {msg && <p className="muted">{msg}</p>}
      {!isStandalone() && <button className="btn" onClick={openInstallGuide}>ホーム画面に追加</button>}
      <button className="btn" onClick={logout}>ログアウト</button>
    </div>
  );
}
