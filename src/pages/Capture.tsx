import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { createSet, listEvents } from '../lib/db';
import { compressImage } from '../lib/image';
import { aiAvailable, extractCandidates } from '../lib/ocr';
import { addDays, todayJST } from '../lib/date';
import { MODES, allowedModesOf, clampTestDay, cycleOf, pretestPlan, PRETEST_CHOICES, PRETEST_MAX_DAYS } from '../shared/modes.js';
import { nextEvent } from '../shared/levels.js';
import type { SetMode } from '../lib/types';

interface Item { question: string; answer: string; checked: boolean; missed?: boolean }

const SUBJECTS = ['国語', '数学', '英語', '理科', '社会', 'その他'];

export default function Capture() {
  const { user, config } = useAuth();
  const nav = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const [image, setImage] = useState<string>('');
  const [items, setItems] = useState<Item[]>([]);
  const [subject, setSubject] = useState('');
  const [title, setTitle] = useState('');
  const [status, setStatus] = useState<'idle' | 'reading' | 'saving'>('idle');
  const [msg, setMsg] = useState('');
  const today = todayJST();
  const modes = allowedModesOf(user) as SetMode[];
  const [mode, setMode] = useState<SetMode>(modes.includes('daily') ? 'daily' : modes[0]);
  const [testDay, setTestDay] = useState(addDays(today, 7));

  // 2週間以内にテストの予定があれば、テスト前用のテスト日の初期値にする
  useEffect(() => {
    if (!user) return;
    listEvents(user.uid).then((evs) => {
      const ev = nextEvent(evs, today);
      if (ev && ev.daysTo >= 1 && ev.daysTo <= PRETEST_MAX_DAYS) setTestDay(ev.start);
    });
  }, [user]);

  async function onFile(f?: File) {
    if (!f) return;
    setMsg('');
    // AI が小さい文字も読めるように少し大きめで送る（保存用は別に小さくする）
    const img = await compressImage(f, 1600, 0.8);
    setImage(img);
    setTitle(`${todayJST().slice(5).replace('-', '/')} の問題`);
    if (!aiAvailable) {
      setItems([{ question: '', answer: '', checked: true }]);
      return;
    }
    setStatus('reading');
    try {
      const r = await extractCandidates(img);
      if (r.subject) setSubject(r.subject);
      // 間違えていた問題を先頭に
      setItems([...r.items].sort((a, b) => Number(!!b.missed) - Number(!!a.missed)).map((i) => ({ ...i, checked: true })));
      if (r.items.length === 0) setMsg('問題を読み取れませんでした。手入力で追加できます。');
    } catch (e: any) {
      setMsg(e.message);
      setItems([{ question: '', answer: '', checked: true }]);
    } finally {
      setStatus('idle');
    }
  }

  const update = (i: number, patch: Partial<Item>) => setItems(items.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const selected = items.filter((i) => i.checked && i.question.trim() && i.answer.trim());

  async function save() {
    if (!user || selected.length === 0) return;
    setStatus('saving');
    try {
      // 保存用はさらに小さく（Firestore 1MB制限）
      const blob = await (await fetch(image)).blob();
      const thumb = await compressImage(blob, 900, 0.6);
      const newId = await createSet(user.uid, config, {
        title: title || '無題', subject: subject || 'その他', image: thumb, mode,
        ...(mode === 'pretest' ? { testDay: clampTestDay(today, testDay) } : {}),
        items: selected.map(({ question, answer }) => ({ question: question.trim(), answer: answer.trim() })),
      });
      alert(mode === 'pretest'
        ? `${selected.length}問を「テスト前用」で登録しました。まず今日1回目のテストをしよう。${clampTestDay(today, testDay).slice(5).replace('-', '/')} が最終チェックで、そのあとは消えます。`
        : mode === 'daily'
          ? `${selected.length}問を「日頃用」で登録しました。まず今日1回目のテストをしよう。最終チェックは ${addDays(today, cycleOf(config.dailyCycle).finalDay).slice(5).replace('-', '/')} です。`
          : `${selected.length}問を「${MODES[mode].label}」で登録しました。${addDays(today, config.intervals[0]).slice(5).replace('-', '/')} の復習リストに入ります。`);
      nav(mode !== 'exam' ? `/test/review/${newId}` : '/sets');
    } catch (e: any) {
      setMsg('保存に失敗しました: ' + e.message);
      setStatus('idle');
    }
  }

  return (
    <div className="stack">
      <h1>問題を撮影</h1>
      <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => onFile(e.target.files?.[0])} />
      {!image ? (
        <>
          <button className="btn primary big" onClick={() => fileRef.current?.click()}>📷 カメラで撮る / 写真を選ぶ</button>
          <p className="muted small">
            {aiAvailable ? '解いた問題を撮ると、AIが読み取って一問一答の候補を作ります。赤ペンで直した正しい答えを使い、間違えた問題には印がつきます。問題化したいものを選んでください。'
              : 'AI読み取りがまだ設定されていません（先生に伝えてください）。写真を見ながら問題と答えを入力できます。'}
          </p>
        </>
      ) : (
        <>
          <img src={image} className="preview" alt="撮影した問題" />
          <button className="link" onClick={() => { setImage(''); setItems([]); fileRef.current?.click(); }}>撮り直す</button>

          {status === 'reading' && <p className="card center">AIが問題を読み取り中…</p>}
          {msg && <p className="error">{msg}</p>}

          {status !== 'reading' && (
            <>
              <fieldset className="seg">
                <legend>モード</legend>
                {(Object.keys(MODES) as SetMode[]).map((m) => (
                  <button key={m} type="button" className={mode === m ? 'on' : ''} disabled={!modes.includes(m)} onClick={() => setMode(m)}>
                    {MODES[m].label}
                  </button>
                ))}
              </fieldset>
              <p className="small muted">{MODES[mode].note}{modes.length < 3 && '（押せないモードは先生の許可が必要です）'}</p>
              {mode === 'pretest' && (() => {
                const days = Math.round((Date.parse(clampTestDay(today, testDay)) - Date.parse(today)) / 864e5);
                const plan = pretestPlan(days).map((d) => addDays(today, d).slice(5).replace('-', '/'));
                return (
                  <div className="stack">
                    <span>何日で覚える？</span>
                    <div className="chips">
                      {PRETEST_CHOICES.map((n) => (
                        <button key={n} type="button" className={days === n ? 'on' : ''} onClick={() => setTestDay(addDays(today, n))}>
                          {n === 7 ? '1週間' : n === 14 ? '2週間' : `${n}日`}
                        </button>
                      ))}
                    </div>
                    <label className="small">期日（テスト日）を指定：明日〜2週間後
                      <input type="date" value={testDay} min={addDays(today, 1)} max={addDays(today, PRETEST_MAX_DAYS)} onChange={(e) => setTestDay(e.target.value)} />
                    </label>
                    <p className="small muted">今日 → {plan.join(' → ')}（最終チェック）。70%未満なら翌日もう一度。</p>
                  </div>
                );
              })()}
              <label>タイトル<input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
              <label>科目
                <input list="subjects" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="例: 社会" />
                <datalist id="subjects">{SUBJECTS.map((s) => <option key={s} value={s} />)}</datalist>
              </label>

              <div className="row between">
                <h2>問題を選ぶ（{selected.length}/{items.length}）</h2>
                <button className="link small" onClick={() => setItems(items.map((i) => ({ ...i, checked: !items.every((x) => x.checked) })))}>全選択/解除</button>
              </div>
              {items.some((i) => i.missed) && (
                <button className="link small" onClick={() => setItems(items.map((i) => ({ ...i, checked: !!i.missed })))}>
                  ✗ 間違えた問題だけ選ぶ（{items.filter((i) => i.missed).length}問）
                </button>
              )}
              {items.map((it, i) => (
                <div key={i} className={`card qedit ${it.checked ? '' : 'off'}`}>
                  <label className="row"><input type="checkbox" checked={it.checked} onChange={(e) => update(i, { checked: e.target.checked })} /> 問題化する
                    {it.missed && <span className="tag miss">✗ 間違えた</span>}</label>
                  <textarea placeholder="問題" value={it.question} onChange={(e) => update(i, { question: e.target.value })} rows={2} />
                  <input placeholder="答え（別解は / で区切る）" value={it.answer} onChange={(e) => update(i, { answer: e.target.value })} />
                  {it.answer.includes('(推定)') && <p className="small error">AIが推定した答えです。確認してください。</p>}
                </div>
              ))}
              <button className="btn" onClick={() => setItems([...items, { question: '', answer: '', checked: true }])}>＋ 手で問題を追加</button>
              <button className="btn primary" disabled={selected.length === 0 || status === 'saving'} onClick={save}>
                {status === 'saving' ? '保存中…' : `${selected.length}問を登録する`}
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}
