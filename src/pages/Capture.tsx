import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { createSet, listEvents } from '../lib/db';
import { compressImage, shrinkPhoto } from '../lib/image';
import CameraCapture from '../components/CameraCapture';
import { aiAvailable, extractCandidates } from '../lib/ocr';
import { addDays, todayJST } from '../lib/date';
import { MODES, allowedModesOf, clampTestDay, cycleOf, pretestLabel, pretestPlan, PRETEST_CHOICES, PRETEST_MAX_DAYS, SAME_DAY_ROUNDS, SAME_DAY_GAP_MIN, TRIAL_PRETEST_DAYS } from '../shared/modes.js';
import { nextEvent } from '../shared/levels.js';
import type { SetMode } from '../lib/types';

interface Item { question: string; answer: string; choices?: string[]; missed?: boolean }
interface Sec { title: string; items: Item[]; checked: boolean }

const SUBJECTS = ['国語', '数学', '英語', '理科', '社会', 'その他'];
const MAX_PHOTOS = 6;

/**
 * 写真を選ぶ欄：アプリの中のカメラで続けて撮る・アルバムからまとめて選ぶ（max 枚まで）。
 * 足すときにスマホの中で小さくしてから持つ（AI に送る時間を短くする）
 */
function PhotoPicker({ label, hint, photos, setPhotos, max = MAX_PHOTOS }: {
  label: string; hint: string; photos: string[]; setPhotos: (p: string[]) => void; max?: number;
}) {
  const pickRef = useRef<HTMLInputElement>(null);
  const camFallbackRef = useRef<HTMLInputElement>(null);
  const [camera, setCamera] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const full = photos.length >= max;

  async function add(files: Blob[]) {
    setNote('');
    if (!files.length) return;
    const room = max - photos.length;
    const take = files.slice(0, room);
    setBusy(true);
    try {
      const imgs = await Promise.all(take.map((f) => shrinkPhoto(f)));
      setPhotos([...photos, ...imgs]);
      if (files.length > room) setNote(`写真は${max}枚までです。${take.length}枚だけ足しました。`);
    } finally { setBusy(false); }
  }
  function cameraFailed() {
    setCamera(false);
    setNote('カメラの使用が許可されていません。スマホのカメラで1枚ずつ撮ってください。');
    camFallbackRef.current?.click();
  }
  const fromInput = (e: React.ChangeEvent<HTMLInputElement>) => { add([...(e.target.files ?? [])]); e.target.value = ''; };

  return (
    <section className="card stack">
      <h2>{label}（{photos.length}/{max}枚）</h2>
      {photos.length === 0 ? <p className="small muted">{hint}</p> : (
        <>
          <div className="thumbs">
            {photos.map((p, i) => (
              <div key={i} className="thumb">
                <img src={p} alt={`${label} ${i + 1}`} />
                <span className="num">{i + 1}</span>
                <button aria-label="外す" onClick={() => setPhotos(photos.filter((_, j) => j !== i))}>×</button>
              </div>
            ))}
          </div>
          <p className="small muted">文字がはっきり写っているか確認してください。</p>
        </>
      )}
      {busy && <p className="small">写真を小さくしています…</p>}
      {note && <p className="small error">{note}</p>}
      <input ref={pickRef} type="file" accept="image/*" multiple hidden onChange={fromInput} />
      <input ref={camFallbackRef} type="file" accept="image/*" capture="environment" hidden onChange={fromInput} />
      <div className="pick-btns">
        <button className="btn" disabled={full || busy} onClick={() => { setNote(''); setCamera(true); }}>
          <span>📷 {photos.length ? '続きを撮る' : 'カメラで撮る'}</span><small>続けて何枚も撮れる</small>
        </button>
        <button className="btn" disabled={full || busy} onClick={() => pickRef.current?.click()}>
          <span>🖼️ {photos.length ? '写真を足す' : '写真を選ぶ'}</span><small>何枚でもまとめて選べる</small>
        </button>
      </div>
      {camera && (
        <CameraCapture max={max - photos.length} label={label.replace(/の写真$/, '')} onFail={cameraFailed}
          onDone={(shots) => { setCamera(false); add(shots); }} />
      )}
    </section>
  );
}

export default function Capture() {
  const { user, config } = useAuth();
  const nav = useNavigate();
  const [problems, setProblems] = useState<string[]>([]);
  const [answers, setAnswers] = useState<string[]>([]);
  const [sections, setSections] = useState<Sec[] | null>(null);
  const [blank, setBlank] = useState(0);
  const [excluded, setExcluded] = useState(0);
  const [manual, setManual] = useState<Item[]>([]);
  const [subject, setSubject] = useState('');
  const [title, setTitle] = useState('');
  const [status, setStatus] = useState<'idle' | 'reading' | 'saving'>('idle');
  const [msg, setMsg] = useState('');
  const today = todayJST();
  const modes = allowedModesOf(user) as SetMode[];
  const [mode, setMode] = useState<SetMode>(modes.includes('daily') ? 'daily' : modes[0]);
  const isTrial = user?.role === 'trial';
  const [testDay, setTestDay] = useState(addDays(today, 7));

  // 2週間以内にテストの予定があれば、テスト前用のテスト日の初期値にする
  useEffect(() => {
    if (!user) return;
    listEvents(user.uid).then((evs) => {
      const ev = nextEvent(evs, today);
      if (!isTrial && ev && ev.daysTo >= 1 && ev.daysTo <= PRETEST_MAX_DAYS) setTestDay(ev.start);
    });
  }, [user]);

  async function read() {
    if (!problems.length) return;
    setMsg('');
    const date = todayJST().slice(5).replace('-', '/');
    if (!aiAvailable) {
      setSections([]);
      setManual([{ question: '', answer: '' }]);
      setTitle(`${date} の問題`);
      return;
    }
    setStatus('reading');
    try {
      const r = await extractCandidates(problems, answers);
      if (r.subject) setSubject(r.subject);
      setSections(r.sections.map((s) => ({ ...s, checked: true })));
      setBlank(r.blank);
      setExcluded(r.excluded);
      setTitle(`${date} ${r.sections.slice(0, 2).map((s) => s.title).join('・')}${r.sections.length > 2 ? ' ほか' : ''}`.trim());
      if (r.sections.length === 0) { setMsg('問題を読み取れませんでした。手入力で追加できます。'); setManual([{ question: '', answer: '' }]); }
    } catch (e: any) {
      setMsg(e.message);
      setSections([]);
      setManual([{ question: '', answer: '' }]);
      setTitle(`${date} の問題`);
    } finally {
      setStatus('idle');
    }
  }

  const toggle = (i: number) => sections && setSections(sections.map((s, j) => (j === i ? { ...s, checked: !s.checked } : s)));
  const updateManual = (i: number, patch: Partial<Item>) => setManual(manual.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const fromSections = (sections ?? []).filter((s) => s.checked).flatMap((s) => s.items.filter((i) => i.question.trim() && i.answer.trim()).map((i) => ({ ...i, section: s.title })));
  const fromManual = manual.filter((i) => i.question.trim() && i.answer.trim());
  const selected = [...fromSections, ...fromManual];
  const total = (sections ?? []).reduce((n, s) => n + s.items.length, 0);
  const guessed = fromSections.filter((i) => i.answer.includes('(推定)')).length;

  function reset() {
    setProblems([]); setAnswers([]); setSections(null); setManual([]); setBlank(0); setMsg('');
  }

  async function save() {
    if (!user || selected.length === 0) return;
    setStatus('saving');
    try {
      // 保存用は1枚目の問題の写真をさらに小さく（Firestore 1MB制限）
      const blob = await (await fetch(problems[0])).blob();
      // 読めない形式（HEIC を読めないブラウザなど）のときは写真なしで保存する
      const thumb = await compressImage(blob, 900, 0.6).catch(() => '');
      const newId = await createSet(user.uid, config, {
        title: title || '無題', subject: subject || 'その他', image: thumb, mode,
        ...(mode === 'pretest' ? { testDay: isTrial ? addDays(today, TRIAL_PRETEST_DAYS) : clampTestDay(today, testDay) } : {}),
        items: selected.map(({ question, answer, choices, section }: Item & { section?: string }) => ({
          question: question.trim(), answer: answer.trim(), ...(choices?.length ? { choices } : {}), ...(section ? { section } : {}),
        })),
      });
      const td = isTrial ? addDays(today, TRIAL_PRETEST_DAYS) : clampTestDay(today, testDay);
      const fin = addDays(today, cycleOf(config.dailyCycle).finalDay).slice(5).replace('-', '/');
      alert(mode === 'pretest'
        ? td === today
          ? `${selected.length}問を「テスト前用（当日）」で登録しました。今日のうちに${SAME_DAY_ROUNDS}回テストして覚えよう。まず1回目！`
          : `${selected.length}問を「テスト前用」で登録しました。まず今日1回目のテストをしよう。${td.slice(5).replace('-', '/')} が最終チェックで、そのあとは消えます。`
        : mode === 'daily'
          ? `${selected.length}問を「日頃用」で登録しました。まず今日1回目のテストをしよう。最終チェックは ${fin} です。`
          : `${selected.length}問を「受験用」で登録しました。まず今日1回目のテストをしよう。最終チェックは ${fin}、合格したら月1回の確認（8択）になります。`);
      nav(`/test/review/${newId}`);
    } catch (e: any) {
      setMsg('保存に失敗しました: ' + e.message);
      setStatus('idle');
    }
  }

  return (
    <div className="stack">
      <h1>問題を登録</h1>
      {sections === null ? (
        <>
          <p className="muted small">
            {aiAvailable ? '解いた問題の写真と、答え（解答・模範解答）の写真を入れてください。AIが小単元ごとに4択の問題を作ります。解答欄が空欄の問題は作りません。'
              : 'AI読み取りがまだ設定されていません（先生に伝えてください）。写真を見ながら問題と答えを入力できます。'}
          </p>
          <PhotoPicker label="問題の写真" hint={`解いた問題集・プリント・ノートが全部写るように撮ってください。長いときは、続きを${MAX_PHOTOS}枚まで足せます。`} photos={problems} setPhotos={setProblems} />
          <PhotoPicker label="解答の写真" hint={`答えのページ・模範解答を撮ってください（${MAX_PHOTOS}枚まで）。無いときは赤ペンの訂正などから作ります。`} photos={answers} setPhotos={setAnswers} />
          {status === 'reading' ? <p className="card center">AIが問題を作っています…（写真が多いと1分ほどかかります）</p> : (
            <button className="btn primary big" disabled={!problems.length} onClick={read}>
              {aiAvailable ? 'AIで問題を作る' : '入力に進む'}
            </button>
          )}
          {msg && <p className="error">{msg}</p>}
        </>
      ) : (
        <>
          <button className="link" onClick={reset}>写真を選び直す</button>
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
              <p className="small muted">{MODES[mode].note}{isTrial ? '（体験では「テスト前」の1週間だけ使えます）' : modes.length < 3 && '（押せないモードは先生の許可が必要です）'}</p>
              {mode === 'pretest' && (() => {
                const days = Math.round((Date.parse(clampTestDay(today, testDay)) - Date.parse(today)) / 864e5);
                const plan = pretestPlan(days).map((d) => addDays(today, d).slice(5).replace('-', '/'));
                return (
                  <div className="stack">
                    <span>何日で覚える？</span>
                    <div className="chips">
                      {PRETEST_CHOICES.map((n) => (
                        <button key={n} type="button" className={days === n ? 'on' : ''} disabled={isTrial && n !== TRIAL_PRETEST_DAYS} onClick={() => setTestDay(addDays(today, n))}>
                          {pretestLabel(n)}
                        </button>
                      ))}
                    </div>
                    {/* テスト日が決まっているとき（例：10日後）だけ使う。カレンダーのテスト予定があれば自動で入る */}
                    {!isTrial && <details className="small">
                      <summary>テスト日を指定する{!PRETEST_CHOICES.includes(days) && `（${pretestLabel(days)}）`}</summary>
                      <label>期日（テスト日）：今日〜2週間後
                        <input type="date" value={testDay} min={today} max={addDays(today, PRETEST_MAX_DAYS)} onChange={(e) => setTestDay(e.target.value)} />
                      </label>
                    </details>}
                    {days === 0
                      ? <p className="small muted">今日のうちに{SAME_DAY_ROUNDS}回（{SAME_DAY_GAP_MIN}分くらいあけて）。3回目が最終チェックで、70%未満ならもう一度。</p>
                      : <p className="small muted">今日 → {plan.join(' → ')}（最終チェック）。70%未満なら翌日もう一度。</p>}
                  </div>
                );
              })()}
              <label>タイトル<input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
              <label>科目
                <input list="subjects" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="例: 社会" />
                <datalist id="subjects">{SUBJECTS.map((s) => <option key={s} value={s} />)}</datalist>
              </label>

              {sections.length > 0 && (
                <>
                  <h2>登録するまとまり（{selected.length}/{total + fromManual.length}問）</h2>
                  {blank > 0 && <p className="small muted">解答欄が空欄だった {blank}問 は作っていません。</p>}
                  {excluded > 0 && <p className="small muted">英単語・漢字の {excluded}問 はこのアプリでは扱わないので作っていません。</p>}
                  {sections.map((s, i) => {
                    const missed = s.items.filter((x) => x.missed).length;
                    return (
                      <div key={i} className={`card section-pick ${s.checked ? '' : 'off'}`}>
                        <label className="row">
                          <input type="checkbox" checked={s.checked} onChange={() => toggle(i)} />
                          <b className="grow">{s.title}</b>
                          <span className="small">{s.items.length}問{missed > 0 && <span className="tag miss">✗{missed}</span>}</span>
                        </label>
                        <details>
                          <summary className="small muted">中身を見る</summary>
                          <ol className="qlist small">
                            {s.items.map((it, k) => <li key={k}>{it.missed && <span className="tag miss">✗</span>} {it.question}<br /><span className="answer">{it.answer}</span></li>)}
                          </ol>
                        </details>
                      </div>
                    );
                  })}
                  {guessed > 0 && <p className="small error">答えが写真に無く、AIが推定した問題が {guessed}問 あります（「(推定)」つき）。</p>}
                </>
              )}
              {manual.map((it, i) => (
                <div key={i} className="card qedit">
                  <textarea placeholder="問題" value={it.question} onChange={(e) => updateManual(i, { question: e.target.value })} rows={2} />
                  <input placeholder="答え（別解は / で区切る）" value={it.answer} onChange={(e) => updateManual(i, { answer: e.target.value })} />
                </div>
              ))}
              <button className="btn" onClick={() => setManual([...manual, { question: '', answer: '' }])}>＋ 手で問題を追加</button>
              <p className="small muted">4択のまちがいの選択肢は、AIが作ったもの（無ければ同じテストのほかの答え）を使います。</p>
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
