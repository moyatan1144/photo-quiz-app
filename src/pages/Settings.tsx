import { useEffect, useState } from 'react';
import { useAuth } from '../auth';
import { updateUser } from '../lib/db';
import { enablePush, pushState, PushState } from '../lib/push';
import { isStandalone } from '../lib/pwa';
import { openInstallGuide } from '../components/InstallGuide';
import { GRADES, gradeAt, schoolYear } from '../shared/modes.js';
import { todayJST } from '../lib/date';

const HOURS = Array.from({ length: 18 }, (_, i) => i + 5); // 5〜22時

export default function Settings() {
  const { user, logout, reload } = useAuth();
  const [push, setPush] = useState<PushState>('default');
  const [hours, setHours] = useState<number[]>(user?.notifyHours ?? []);
  const [name, setName] = useState(user?.displayName ?? '');
  const [msg, setMsg] = useState('');
  const [grade, setGrade] = useState<number>(gradeAt(user, todayJST()));

  useEffect(() => { pushState().then(setPush); }, []);
  if (!user) return null;

  const toggleHour = (h: number) => setHours(hours.includes(h) ? hours.filter((x) => x !== h) : [...hours, h].sort((a, b) => a - b));
  const save = async () => {
    await updateUser(user.uid, { notifyHours: hours, displayName: name, grade, gradeYear: schoolYear(todayJST()) });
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
          <button className="btn primary" onClick={async () => setPush(await enablePush(user.uid))}>通知をオンにする</button>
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

      <section className="card stack">
        <h2>プロフィール</h2>
        <label>表示名<input value={name} onChange={(e) => setName(e.target.value)} /></label>
        {user.role === 'student' && (
          <label>学年（4月に自動で進級します）
            <select value={grade} onChange={(e) => setGrade(Number(e.target.value))}>
              {GRADES.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
            </select>
          </label>
        )}
        <p className="small muted">{user.email}（{user.role === 'admin' ? '管理者' : '生徒'}）</p>
      </section>

      <button className="btn primary" onClick={save}>保存</button>
      {msg && <p className="muted">{msg}</p>}
      {!isStandalone() && <button className="btn" onClick={openInstallGuide}>ホーム画面に追加</button>}
      <button className="btn" onClick={logout}>ログアウト</button>
    </div>
  );
}
