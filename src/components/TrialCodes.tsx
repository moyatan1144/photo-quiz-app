import { useEffect, useMemo, useState } from 'react';
import { createTrialCode, deleteTrialCode, listTrialCodes } from '../lib/db';
import { trialDaysLeft } from '../shared/modes.js';
import type { TrialCode, UserDoc } from '../lib/types';

/** 管理者：体験会コード（参加者みんなで同じコード。登録した日から7日間。教室とは別） */
export default function TrialCodes({ users }: { users: UserDoc[] }) {
  const [codes, setCodes] = useState<TrialCode[] | null>(null);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const load = () => listTrialCodes().then(setCodes).catch((e) => setMsg(e.message));
  useEffect(() => { load(); }, []);

  const trials = useMemo(() => users.filter((u) => u.role === 'trial'), [users]);
  const byCode = useMemo(() => {
    const m: Record<string, { active: number; ended: number }> = {};
    for (const u of trials) {
      const k = u.joinCode ?? '';
      m[k] ??= { active: 0, ended: 0 };
      if (trialDaysLeft(u)) m[k].active++; else m[k].ended++;
    }
    return m;
  }, [trials]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    try { await createTrialCode(label); setLabel(''); await load(); }
    catch (err: any) { setMsg('作れませんでした: ' + err.message); }
    finally { setBusy(false); }
  }
  async function stop(c: TrialCode) {
    if (!confirm(`体験会コード ${c.code}（${c.label}）の受付を止めますか？\n登録済みの人は期限まで使えます。`)) return;
    await deleteTrialCode(c.code); load();
  }
  const url = `${location.origin}/trial`;

  return (
    <section className="card stack">
      <h2>体験会コード</h2>
      <p className="small muted">
        体験用のページ <b>{url}</b> でこのコードを入れた人が、登録した日から<b>7日間</b>使えます。
        使えるのは「撮影 → テスト前（1週間）」だけで、教室の画面には出ません。
      </p>
      {msg && <p className="error">{msg}</p>}
      {codes === null ? <p className="muted">読み込み中…</p> : codes.length === 0 ? (
        <p className="small muted">まだありません。</p>
      ) : (
        <ul className="list">
          {codes.map((c) => {
            const n = byCode[c.code] ?? { active: 0, ended: 0 };
            return (
              <li key={c.code} className="stack code-row">
                <div><b className="code">{c.code}</b>　{c.label}</div>
                <div className="row between small">
                  <span className="muted">体験中 {n.active}人・終了 {n.ended}人</span>
                  <span className="row">
                    <button className="link small" onClick={() => navigator.clipboard?.writeText(`体験会コード：${c.code}\n${url}`)}>コピー</button>
                    <button className="link small error" onClick={() => stop(c)}>受付を止める</button>
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <form className="row" onSubmit={create}>
        <input className="grow" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="例: 1月の体験会" />
        <button className="btn primary" disabled={busy}>{busy ? '作成中…' : '作る'}</button>
      </form>
      {trials.length > 0 && (
        <details className="small">
          <summary>体験の人（{trials.length}人）</summary>
          <ul className="list">
            {trials.map((u) => (
              <li key={u.uid} className="row between">
                <span>{u.displayName}</span>
                <span className="muted">{trialDaysLeft(u) ? `あと${trialDaysLeft(u)}日` : '終了'}（{new Date(u.createdAt).toLocaleDateString('ja-JP')}登録）</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
