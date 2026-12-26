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
interface Sec { title: string; items: Item[]; checked: boolean; subject: string }

const SUBJECTS = ['国語', '数学', '英語', '理科', '社会', 'その他'];
/** 1科目の写真の上限（1科目＝AIへの1回の送信） */
const PER_SUBJECT = 5;
/** 1回の登録の写真の合計の上限 */
const MAX_TOTAL = 20;

/**
 * 写真を選ぶ欄：アプリの中のカメラで続けて撮る・アルバムからまとめて選ぶ（max 枚まで）。
 * 足すときにスマホの中で小さくしてから持つ（AI に送る時間を短くする）
 */
function PhotoPicker({ label, hint, photos, setPhotos, max = PER_SUBJECT, limitNote }: {
  label: string; hint: string; photos: string[]; setPhotos: (p: string[]) => void; max?: number; limitNote?: string;
}) {
  const pickRef = useRef<HTMLInputElement>(null);
  const camFallbackRef = useRef<HTMLInputElement>(null);
  const [camera, setCamera] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const full = max <= 0;

  async function add(files: Blob[]) {
    setNote('');
    if (!files.length) return;
    const room = max;
    const take = files.slice(0, room);
    setBusy(true);
    try {
      const imgs = await Promise.all(take.map((f) => shrinkPhoto(f)));
      setPhotos([...photos, ...imgs]);
      if (files.length > room) setNote(`${limitNote ?? `写真は${max}枚までです。`}${take.length}枚だけ足しました。`);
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
      <h2>{label}（{photos.length}枚）</h2>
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
      {full && !busy && <p className="small muted">{limitNote ?? `写真は${max}枚までです。`}</p>}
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
        <CameraCapture max={max} label={label.replace(/の写真$/, '')} onFail={cameraFailed}
          onDone={(shots) => { setCamera(false); add(shots); }} />
      )}
    </section>
  );
}

export default function Capture() {
  const { user, config } = useAuth();
  const nav = useNavigate();
  // 科目ごとの写真
  const [photos, setPhotos] = useState<Record<string, string[]>>({});
  const [cur, setCur] = useState(SUBJECTS[0]);
  const [progress, setProgress] = useState<Record<string, 'reading' | 'done' | 'error'>>({});
  const [titles, setTitles] = useState<Record<string, string>>({});
  /** 「今日の分は全部撮りましたか？」の確認 */
  const [confirming, setConfirming] = useState(false);
  const [sections, setSections] = useState<Sec[] | null>(null);
  const [blank, setBlank] = useState(0);
  const [excluded, setExcluded] = useState(0);
  const [manual, setManual] = useState<Item[]>([]);
  /** 手で追加する問題の科目 */
  const [subject, setSubject] = useState('');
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

  const subjectsWithPhotos = SUBJECTS.filter((x) => photos[x]?.length);
  const totalPhotos = subjectsWithPhotos.reduce((n, x) => n + photos[x].length, 0);

  async function read() {
    if (!subjectsWithPhotos.length) return;
    setMsg('');
    const date = todayJST().slice(5).replace('-', '/');
    setSubject(subjectsWithPhotos[0]);
    if (!aiAvailable) {
      setSections([]);
      setManual([{ question: '', answer: '' }]);
      setTitles(Object.fromEntries(subjectsWithPhotos.map((x) => [x, `${date} ${x}`])));
      return;
    }
    setStatus('reading');
    setProgress(Object.fromEntries(subjectsWithPhotos.map((x) => [x, 'reading'])));
    // 1科目ずつ別々に AI に送る（同時に送って待ち時間を短く。1回に送る写真は5枚まで）
    const results = await Promise.all(subjectsWithPhotos.map(async (x) => {
      try {
        const r = await extractCandidates(photos[x], [], x);
        setProgress((p) => ({ ...p, [x]: 'done' }));
        return { x, r };
      } catch (e: any) {
        setProgress((p) => ({ ...p, [x]: 'error' }));
        return { x, err: String(e.message ?? e) };
      }
    }));
    const secs: Sec[] = [];
    const errs: string[] = [];
    const t: Record<string, string> = {};
    let bl = 0, ex = 0;
    for (const res of results) {
      if ('err' in res) { errs.push(`${res.x}：${res.err}`); continue; }
      const { x, r } = res;
      secs.push(...r.sections.map((sec) => ({ ...sec, checked: true, subject: x })));
      bl += r.blank; ex += r.excluded;
      t[x] = `${date} ${x} ${r.sections.slice(0, 2).map((sec) => sec.title).join('・')}${r.sections.length > 2 ? ' ほか' : ''}`.trim();
      if (!r.sections.length) errs.push(`${x}：問題を読み取れませんでした`);
    }
    setSections(secs);
    setBlank(bl); setExcluded(ex); setTitles(t);
    if (errs.length) setMsg(errs.join('\n') + (secs.length ? '' : '\n手入力で追加できます。'));
    if (!secs.length) setManual([{ question: '', answer: '' }]);
    setStatus('idle');
  }

  const toggle = (i: number) => sections && setSections(sections.map((s, j) => (j === i ? { ...s, checked: !s.checked } : s)));
  const updateManual = (i: number, patch: Partial<Item>) => setManual(manual.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const fromSections = (sections ?? []).filter((s) => s.checked).flatMap((s) => s.items.filter((i) => i.question.trim() && i.answer.trim()).map((i) => ({ ...i, section: s.title, subject: s.subject })));
  const fromManual = manual.filter((i) => i.question.trim() && i.answer.trim()).map((i) => ({ ...i, subject: subject || 'その他' }));
  const selected = [...fromSections, ...fromManual];
  const total = (sections ?? []).reduce((n, s) => n + s.items.length, 0);
  const guessed = fromSections.filter((i) => i.answer.includes('(推定)')).length;

  function reset() {
    setPhotos({}); setSections(null); setManual([]); setBlank(0); setMsg(''); setProgress({}); setTitles({});
  }

  async function save() {
    if (!user || selected.length === 0) return;
    setStatus('saving');
    try {
      // 科目ごとに1つの問題セットにする
      const groups = new Map<string, typeof selected>();
      for (const it of selected) groups.set(it.subject, [...(groups.get(it.subject) ?? []), it]);
      const td = isTrial ? addDays(today, TRIAL_PRETEST_DAYS) : clampTestDay(today, testDay);
      const date = today.slice(5).replace('-', '/');
      const ids: string[] = [];
      for (const [subj, items] of groups) {
        // 保存用はその科目の1枚目の写真をさらに小さく（Firestore 1MB制限）。読めない形式なら写真なし
        const first = photos[subj]?.[0];
        const thumb = first ? await compressImage(await (await fetch(first)).blob(), 900, 0.6).catch(() => '') : '';
        ids.push(await createSet(user.uid, config, {
          title: (titles[subj] || `${date} ${subj}`).trim(), subject: subj, image: thumb, mode,
          ...(mode === 'pretest' ? { testDay: td } : {}),
          items: items.map(({ question, answer, choices, section }: Item & { section?: string }) => ({
            question: question.trim(), answer: answer.trim(), ...(choices?.length ? { choices } : {}), ...(section ? { section } : {}),
          })),
        }));
      }
      const fin = addDays(today, cycleOf(config.dailyCycle).finalDay).slice(5).replace('-', '/');
      const what = groups.size > 1 ? `${[...groups.keys()].join('・')}の${selected.length}問（${groups.size}セット）` : `${selected.length}問`;
      alert(mode === 'pretest'
        ? td === today
          ? `${what}を「テスト前用（当日）」で登録しました。今日のうちに${SAME_DAY_ROUNDS}回テストして覚えよう。まず1回目！`
          : `${what}を「テスト前用」で登録しました。まず今日1回目のテストをしよう。${td.slice(5).replace('-', '/')} が最終チェックで、そのあとは消えます。`
        : mode === 'daily'
          ? `${what}を「日頃用」で登録しました。まず今日1回目のテストをしよう。最終チェックは ${fin} です。`
          : `${what}を「受験用」で登録しました。まず今日1回目のテストをしよう。最終チェックは ${fin}、合格したら月1回の確認（8択）になります。`);
      // 1科目ならそのままテスト、複数ならホームの一覧から
      nav(ids.length === 1 ? `/test/review/${ids[0]}` : '/');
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
            {aiAvailable ? `解いた問題の写真を科目ごとに入れてください（1科目${PER_SUBJECT}枚まで・全部で${MAX_TOTAL}枚まで）。AIが科目ごとに小単元に分けて選択式の問題を作ります。解答欄が空欄の問題は作りません。`
              : 'AI読み取りがまだ設定されていません（先生に伝えてください）。写真を見ながら問題と答えを入力できます。'}
          </p>
          <div className="chips subject-chips">
            {SUBJECTS.map((x) => (
              <button key={x} type="button" className={cur === x ? 'on' : ''} onClick={() => setCur(x)}>
                {x}{photos[x]?.length ? <b> {photos[x].length}</b> : null}
              </button>
            ))}
          </div>
          <p className="small muted">合計 {totalPhotos}/{MAX_TOTAL}枚{subjectsWithPhotos.length > 0 && `（${subjectsWithPhotos.map((x) => `${x}${photos[x].length}`).join('・')}）`}</p>
          <PhotoPicker key={cur} label={`${cur}の問題の写真`}
            hint={`解いた${cur}の問題集・プリント・ノートが全部写るように撮ってください。長いときは、続きを${PER_SUBJECT}枚まで足せます。`}
            photos={photos[cur] ?? []} setPhotos={(list) => setPhotos((all) => ({ ...all, [cur]: list }))}
            max={Math.min(PER_SUBJECT - (photos[cur]?.length ?? 0), MAX_TOTAL - totalPhotos)}
            limitNote={(photos[cur]?.length ?? 0) >= PER_SUBJECT || PER_SUBJECT - (photos[cur]?.length ?? 0) <= MAX_TOTAL - totalPhotos ? `写真は1科目${PER_SUBJECT}枚までです。` : `写真は全部で${MAX_TOTAL}枚までです。`} />
          {status === 'reading' ? (
            <div className="card stack">
              <p className="center">AIが問題を作っています…（写真が多いと1〜2分かかります）</p>
              <ul className="list small">
                {Object.entries(progress).map(([x, st]) => <li key={x}>{x}：{st === 'reading' ? '読み取り中…' : st === 'done' ? '✓ できました' : '✗ 失敗'}</li>)}
              </ul>
            </div>
          ) : (
            <>
              <button className="btn primary big" disabled={!totalPhotos} onClick={() => setConfirming(true)}>
                今日の分をまとめて登録{subjectsWithPhotos.length > 0 && `（${subjectsWithPhotos.length}科目・${totalPhotos}枚）`}
              </button>
              <p className="small muted center">科目を切り替えて全部撮ってから押してください。撮った写真は科目を切り替えても残ります。</p>
            </>
          )}
          {confirming && (
            <div className="modal-bg" onClick={() => setConfirming(false)}>
              <div className="modal stack" onClick={(e) => e.stopPropagation()}>
                <h2>今日の分は全部撮りましたか？</h2>
                <ul className="list">
                  {subjectsWithPhotos.map((x) => <li key={x} className="row between"><b>{x}</b><span>{photos[x].length}枚</span></li>)}
                </ul>
                <p className="small muted">
                  {SUBJECTS.filter((x) => !photos[x]?.length && x !== 'その他').join('・')}{SUBJECTS.some((x) => !photos[x]?.length && x !== 'その他') && ' はまだ撮っていません。'}
                  {aiAvailable ? 'OK を押すと、科目ごとに AI が問題を作ります（1〜2分）。' : 'OK を押すと、問題と答えの入力に進みます。'}
                </p>
                <button className="btn primary big" onClick={() => { setConfirming(false); read(); }}>OK（問題を作る）</button>
                <button className="btn" onClick={() => setConfirming(false)}>まだ撮る</button>
              </div>
            </div>
          )}
          {msg && <p className="error pre">{msg}</p>}
        </>
      ) : (
        <>
          <button className="link" onClick={reset}>写真を選び直す</button>
          {msg && <p className="error pre">{msg}</p>}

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

              {sections.length > 0 && (
                <>
                  <h2>登録するまとまり（{selected.length}/{total + fromManual.length}問）</h2>
                  {blank > 0 && <p className="small muted">解答欄が空欄だった {blank}問 は作っていません。</p>}
                  {excluded > 0 && <p className="small muted">英単語・漢字の {excluded}問 はこのアプリでは扱わないので作っていません。</p>}
                  {sections.map((s, i) => {
                    const missed = s.items.filter((x) => x.missed).length;
                    const head = i === 0 || sections[i - 1].subject !== s.subject;
                    return (<div key={i} className="stack">
                      {head && <label className="subject-head"><b>{s.subject}</b>のタイトル
                        <input value={titles[s.subject] ?? ''} onChange={(e) => setTitles({ ...titles, [s.subject]: e.target.value })} /></label>}
                      <div className={`card section-pick ${s.checked ? '' : 'off'}`}>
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
                    </div>);
                  })}
                  {guessed > 0 && <p className="small error">答えが写真に無く、AIが推定した問題が {guessed}問 あります（「(推定)」つき）。</p>}
                </>
              )}
              {manual.length > 0 && (
                <label>手で追加する問題の科目
                  <select value={subject} onChange={(e) => setSubject(e.target.value)}>
                    {SUBJECTS.map((x) => <option key={x} value={x}>{x}</option>)}
                  </select>
                </label>
              )}
              {manual.length > 0 && !(sections ?? []).some((sec) => sec.subject === (subject || 'その他')) && (
                <label>タイトル<input value={titles[subject || 'その他'] ?? ''} placeholder={`${today.slice(5).replace('-', '/')} ${subject || 'その他'}`}
                  onChange={(e) => setTitles({ ...titles, [subject || 'その他']: e.target.value })} /></label>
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
