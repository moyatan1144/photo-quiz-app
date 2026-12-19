import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth';
import { getSet, heartbeat, listQuestions, recordAbort, reportAbortToAdmin, saveResult, setPresence } from '../lib/db';
import { formatDuration, todayJST } from '../lib/date';
import { cycleOf, dailyFinalDay } from '../shared/modes.js';
import { isCorrectInput, shuffle } from '../lib/srs';
import type { Question, QuizSet, TestType } from '../lib/types';

type Phase = 'loading' | 'intro' | 'running' | 'done' | 'aborted' | 'empty';

const LABEL: Record<TestType, string> = { review: '復習', weekly: 'まとめテスト', weak: '苦手テスト' };

export default function Test() {
  const { type = 'review', setId } = useParams<{ type: TestType; setId?: string }>();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const { user, config } = useAuth();

  const [phase, setPhase] = useState<Phase>('loading');
  const phaseRef = useRef<Phase>('loading');
  const go = (p: Phase) => { phaseRef.current = p; setPhase(p); };

  const [pool, setPool] = useState<Question[]>([]);
  const [qs, setQs] = useState<Question[]>([]);
  const [set, setSet] = useState<QuizSet | null>(null);
  const [idx, setIdx] = useState(0);
  const [results, setResults] = useState<Record<string, boolean>>({});
  const [input, setInput] = useState('');
  const [judged, setJudged] = useState<boolean | null>(null);
  const [timeAttack, setTimeAttack] = useState(sp.get('ta') === '1');
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [finalScore, setFinalScore] = useState<{ score: number; sec: number; nextDue?: string; becameWeak?: number; graduated?: boolean; finalFailed?: boolean; becameSuperWeak?: number; leftWeak?: number } | null>(null);
  const [saving, setSaving] = useState(false);

  const subject = sp.get('subject') ?? 'all';
  const count = Number(sp.get('count') ?? 0);
  const label = set ? `${LABEL[type]}：${set.title}` : LABEL[type];
  const limitSec = timeAttack ? qs.length * config.timeAttackSecPerQuestion : 0;

  // ---- 出題の準備 ----
  useEffect(() => {
    if (!user) return;
    (async () => {
      let list: Question[];
      if (type === 'review' && setId) {
        const [s, q] = await Promise.all([getSet(user.uid, setId), listQuestions(user.uid, { setId })]);
        setSet(s);
        list = q.filter((x) => !x.weak); // 苦手リストの問題は普段の復習に出さない
      } else {
        const all = await listQuestions(user.uid, type === 'weak' ? { weak: true } : undefined);
        // 超苦手（ノートで暗記中）はアプリでは出さない
        list = all.filter((q) => !q.superWeak && (type === 'weak' || q.missCount >= config.weeklyMinMiss) && (subject === 'all' || q.subject === subject));
      }
      setPool(list);
      go(list.length ? 'intro' : 'empty');
    })();
  }, [user, type, setId]);

  const prepare = useCallback(() => {
    const ordered = shuffle(pool);
    setQs(count > 0 ? ordered.slice(0, count) : ordered);
    setIdx(0); setResults({}); setInput(''); setJudged(null);
  }, [pool, count]);

  useEffect(() => { if (phase === 'intro') prepare(); }, [phase, prepare]);

  // ---- 途中離脱（画面移動）で強制終了 ----
  const abort = useCallback(() => {
    if (phaseRef.current !== 'running' || !user) return;
    go('aborted');
    const answered = Object.keys(results).length;
    recordAbort(user.uid, {
      type, setId, total: qs.length, correct: Object.values(results).filter(Boolean).length,
      score: 0, durationSec: Math.round((Date.now() - startedAt) / 1000), timeAttack, aborted: true,
      startedAt, finishedAt: Date.now(),
    }).catch(() => {});
    if (answered > 0) reportAbortToAdmin(user.uid, user.displayName, type, user.classroomId ?? '').catch(() => {});
    setPresence(user.uid, { name: user.displayName, status: 'idle', classroomId: user.classroomId ?? '' }).catch(() => {});
  }, [user, results, qs, startedAt, timeAttack, type, setId]);

  useEffect(() => {
    if (phase !== 'running') return;
    const onVis = () => { if (document.visibilityState === 'hidden') abort(); };
    const onPop = () => abort();
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    history.pushState({ testing: true }, '', location.href); // 「戻る」を検知するためのダミー履歴
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', abort);
    window.addEventListener('popstate', onPop);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', abort);
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [phase, abort]);

  // ---- 経過時間・ハートビート ----
  useEffect(() => {
    if (phase !== 'running') return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [phase]);

  useEffect(() => {
    if (phase !== 'running' || !user) return;
    const t = setInterval(() => heartbeat(user.uid, `${idx + 1}/${qs.length}`).catch(() => {}), 20000);
    return () => clearInterval(t);
  }, [phase, user, idx, qs.length]);

  const elapsed = phase === 'running' ? Math.max(0, (now - startedAt) / 1000) : 0;

  // ---- 終了処理 ----
  const finish = useCallback(async (res: Record<string, boolean>) => {
    if (!user || phaseRef.current !== 'running') return;
    go('done');
    setSaving(true);
    const correct = qs.filter((q) => res[q.id]).length;
    const score = qs.length ? correct / qs.length : 0;
    const sec = Math.round((Date.now() - startedAt) / 1000);
    setFinalScore({ score, sec });
    try {
      const r = await saveResult(user.uid, config, qs, res, {
        type, setId, total: qs.length, correct, score, durationSec: sec, timeAttack, aborted: false,
        startedAt, finishedAt: Date.now(),
      }, set ?? undefined);
      const fresh = set ? await getSet(user.uid, set.id) : null;
      setFinalScore({ score, sec, nextDue: fresh?.nextDue, becameWeak: r.becameWeak, graduated: r.graduated, finalFailed: r.finalFailed, becameSuperWeak: r.becameSuperWeak, leftWeak: r.leftWeak });
    } finally {
      setSaving(false);
      setPresence(user.uid, { name: user.displayName, status: 'idle', classroomId: user.classroomId ?? '' }).catch(() => {});
    }
  }, [user, qs, startedAt, config, type, setId, timeAttack, set]);

  useEffect(() => {
    if (phase === 'running' && timeAttack && elapsed >= limitSec) finish(results);
  }, [elapsed]);

  function start() {
    if (!user) return;
    setStartedAt(Date.now());
    setNow(Date.now());
    go('running');
    setPresence(user.uid, {
      name: user.displayName, status: 'testing', testType: type, label, progress: `1/${qs.length}`, startedAt: Date.now(), classroomId: user.classroomId ?? '',
    }).catch(() => {});
  }

  function answer(correct: boolean) {
    const q = qs[idx];
    const next = { ...results, [q.id]: correct };
    setResults(next);
    setInput(''); setJudged(null);
    if (idx + 1 >= qs.length) finish(next);
    else {
      setIdx(idx + 1);
      if (user) heartbeat(user.uid, `${idx + 2}/${qs.length}`).catch(() => {});
    }
  }

  // ---- 画面 ----
  if (phase === 'loading') return <div className="center muted">準備中…</div>;
  if (phase === 'empty')
    return (
      <div className="test-card stack">
        <p>出題できる問題がありません。</p>
        <button className="btn" onClick={() => nav('/')}>ホームへ</button>
      </div>
    );

  if (phase === 'intro' || phase === 'aborted')
    return (
      <div className="test-card stack">
        {phase === 'aborted' && (
          <div className="alert">
            <b>画面を移動したので、テストを終了しました。</b>
            <p>もう一度、最初から挑戦しよう！</p>
          </div>
        )}
        <h1>{label}</h1>
        <p className="big-num">{qs.length}<small>問</small></p>
        <div className="notice">
          <b>🔒 1回のテストは集中して解こう</b>
          <p>テスト中に画面を移動する（ホームに戻る・他のアプリを開く・戻るボタン）と、<b>最初からやり直し</b>になっちゃうよ。</p>
        </div>
        <p className="small muted">答えを入力すると、アプリが採点します。</p>
        <label className="row">
          <input type="checkbox" checked={timeAttack} onChange={(e) => setTimeAttack(e.target.checked)} />
          タイムアタック（制限 {formatDuration(qs.length * config.timeAttackSecPerQuestion)}）
        </label>
        <button className="btn primary big" onClick={start}>スタート</button>
        <button className="link" onClick={() => nav(-1)}>やめる</button>
      </div>
    );

  if (phase === 'done' && finalScore) {
    const missed = qs.filter((q) => results[q.id] === false || !(q.id in results));
    const pct = Math.round(finalScore.score * 100);
    // 日頃用は写真のサイクル（合格ライン70%固定）、ほかは強度の合格ライン
    const isDaily = !!set && (set.mode || 'daily') !== 'exam';
    const passRate = isDaily ? cycleOf(config.dailyCycle).passRate : config.passRate;
    const passed = finalScore.score >= passRate;
    const finalDay = set && isDaily ? dailyFinalDay({ cycleStart: set.cycleStart || todayJST() }, config.dailyCycle) : null;
    const nd = finalScore.nextDue;
    return (
      <div className="test-card stack">
        <h1>結果</h1>
        <p className={`big-num ${passed ? 'ok' : 'ng'}`}>{pct}<small>%</small></p>
        <p className="center muted">{qs.length - missed.length}/{qs.length}問正解・{formatDuration(finalScore.sec)}</p>
        {finalScore.graduated ? (
          <p className="center notice">🎉 <b>最終チェック合格！</b> この問題セットは覚えたので終わりです。</p>
        ) : finalScore.finalFailed ? (
          <p className="notice">📝 最終チェックは{Math.round(passRate * 100)}%に届かなかったよ。<b>下の間違えた問題をノートに書き出そう。</b>
            {set?.mode !== 'pretest' && <>間違えた問題は<b>苦手リスト</b>に入れました。</>}</p>
        ) : set && nd && (
          <p className="center">
            {passed ? '合格！' : `${Math.round(passRate * 100)}%に届かなかったので、もう一度。`}
            次回は <b>{nd.slice(5).replace('-', '/')}</b>
            {isDaily && finalDay && (nd === finalDay ? <>（最終チェック）</> : <><br /><span className="small muted">最終チェック {finalDay.slice(5).replace('-', '/')}</span></>)}
          </p>
        )}
        {!!finalScore.becameSuperWeak && (
          <p className="notice small">✍️ {finalScore.becameSuperWeak}問は何度やっても覚えられなかったので<b>超苦手</b>にしました。アプリでは出さないので、<b>ノートに書いて覚えよう</b>。覚えたら苦手リストの画面から「アプリで確認する」を押してね。</p>
        )}
        {!!finalScore.leftWeak && (
          <p className="notice small">👍 {finalScore.leftWeak}問は3回つづけて正解したので、苦手リストから外しました。</p>
        )}
        {!!finalScore.becameWeak && (
          <p className="notice small">{finalScore.becameWeak}問が累計{config.weakThreshold}回ミスになったので<b>苦手リスト</b>に移しました。苦手リストから練習しよう。</p>
        )}
        {saving && <p className="muted center">保存中…</p>}
        {missed.length > 0 && (
          <>
            <h2>まちがえた問題</h2>
            <ol className="qlist">
              {missed.map((q) => <li key={q.id}>{q.question}<br /><span className="answer">{q.answer}</span></li>)}
            </ol>
          </>
        )}
        <button className="btn primary" disabled={saving} onClick={() => nav('/')}>ホームへ</button>
      </div>
    );
  }

  // running
  const q = qs[idx];
  if (!q) return null;
  const remain = limitSec - elapsed;
  return (
    <div className="test-run">
      <div className="test-head">
        <span>{idx + 1} / {qs.length}</span>
        <span className={timeAttack && remain < 10 ? 'ng' : ''}>
          ⏱ {timeAttack ? `残り ${formatDuration(Math.max(0, remain))}` : formatDuration(elapsed)}
        </span>
      </div>
      <div className="progress"><div style={{ width: `${(idx / qs.length) * 100}%` }} /></div>
      <div className="test-q">{q.question}</div>

      {judged === null ? (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); if (input.trim()) setJudged(isCorrectInput(input, q.answer)); }}>
          <input autoFocus value={input} onChange={(e) => setInput(e.target.value)} placeholder="答えを入力"
            enterKeyHint="done" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} />
          <button className="btn primary big" disabled={!input.trim()}>答え合わせ</button>
          <button type="button" className="link small" onClick={() => setJudged(false)}>わからない</button>
        </form>
      ) : (
        <>
          <div className={`test-a ${judged ? 'ok' : 'ng'}`}>{judged ? '○ 正解' : '× 不正解'}<br /><small>答え：{q.answer}</small>
            {!judged && input && <><br /><small className="muted">あなたの答え：{input}</small></>}</div>
          <button className="btn primary big" autoFocus onClick={() => answer(judged)}>次へ</button>
        </>
      )}
    </div>
  );
}
