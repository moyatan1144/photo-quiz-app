import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth';
import { getSet, heartbeat, listQuestions, recordAbort, reportAbortToAdmin, saveResult, setPresence } from '../lib/db';
import { formatDuration, todayJST } from '../lib/date';
import { SAME_DAY_GAP_MIN, SAME_DAY_ROUNDS, cycleOf, dailyFinalDay } from '../shared/modes.js';

const hhmm = (t: number) => new Date(t).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tokyo' });
import { GRADING, SLOW_SEC, choiceCount, grade, isChoiceCorrect, isFinalCheck, makeChoices, nextCount, pickQuestions, tally } from '../shared/quiz.js';
import type { Mark, Question, QuizSet, TestType } from '../lib/types';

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
  /** 4択のまちがい選択肢を補うための問題（出題しない苦手の問題も含む） */
  const [others, setOthers] = useState<Question[]>([]);
  const [qs, setQs] = useState<Question[]>([]);
  const [set, setSet] = useState<QuizSet | null>(null);
  const [idx, setIdx] = useState(0);
  const [results, setResults] = useState<Record<string, Mark>>({});
  /** いまの問題で押した選択肢と採点（押すまで null） */
  const [picked, setPicked] = useState<{ choice: string; mark: Mark; sec: number } | null>(null);
  const qStartRef = useRef(0);
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [finalScore, setFinalScore] = useState<{ score: number; sec: number; nextCount?: number; nextDue?: string; fresh?: QuizSet | null; becameWeak?: number; graduated?: boolean; finalFailed?: boolean; becameSuperWeak?: number; leftWeak?: number } | null>(null);
  const [saving, setSaving] = useState(false);

  const subject = sp.get('subject') ?? 'all';
  const count = Number(sp.get('count') ?? 0);
  const label = set ? `${LABEL[type]}：${set.title}` : LABEL[type];
  const today = todayJST();
  /** 最終チェックの日は全部出す。ふだんは前回の結果で決めた数（満点が続くと減る） */
  const finalCheck = type === 'review' && isFinalCheck(set, today, config.dailyCycle);
  const monthlyCheck = type === 'review' && !!set?.monthly;
  /** ホームで今日の量を30分（受験用は60分）に収めたときは ?count= で減らした数が来る */
  const planned = type === 'review' ? (finalCheck || monthlyCheck ? 0 : count || set?.nextCount || 0) : count;
  /** 選択肢の数：ふだん4択・最終チェック6択・受験用の月1回8択（まとめ・苦手は4択） */
  const nChoices = type === 'review' ? choiceCount(set, today, config.dailyCycle) : 4;

  // ---- 出題の準備 ----
  useEffect(() => {
    if (!user) return;
    (async () => {
      let list: Question[];
      if (type === 'review' && setId) {
        const [s, q] = await Promise.all([getSet(user.uid, setId), listQuestions(user.uid, { setId })]);
        setSet(s);
        setOthers(q);
        list = q.filter((x) => !x.weak); // 苦手リストの問題は普段の復習に出さない
      } else {
        const all = await listQuestions(user.uid);
        setOthers(all);
        // 超苦手（ノートで暗記中）はアプリでは出さない
        list = all.filter((q) => !q.superWeak && (type === 'weak' ? q.weak : q.missCount >= config.weeklyMinMiss) && (subject === 'all' || q.subject === subject));
      }
      setPool(list);
      go(list.length ? 'intro' : 'empty');
    })();
  }, [user, type, setId]);

  const prepare = useCallback(() => {
    setQs(pickQuestions(pool, planned));
    setIdx(0); setResults({}); setPicked(null);
  }, [pool, planned]);

  // 4択の選択肢（問題ごとに1回だけ混ぜる）
  const choices = useMemo(() => (qs[idx] ? makeChoices(qs[idx], others.length ? others : pool, Math.random, nChoices) : []), [qs, idx, others, pool, nChoices]);

  useEffect(() => { if (phase === 'intro') prepare(); }, [phase, prepare]);

  // ---- 途中離脱（画面移動）で強制終了 ----
  const abort = useCallback(() => {
    if (phaseRef.current !== 'running' || !user) return;
    go('aborted');
    const answered = Object.keys(results).length;
    recordAbort(user.uid, {
      type, setId, total: qs.length, correct: Object.values(results).filter((m) => m === 'o').length,
      score: 0, durationSec: Math.round((Date.now() - startedAt) / 1000), aborted: true,
      startedAt, finishedAt: Date.now(),
    }).catch(() => {});
    if (answered > 0 && user.role !== 'trial') reportAbortToAdmin(user.uid, user.displayName, type, user.classroomId ?? '').catch(() => {});
    setPresence(user.uid, { name: user.displayName, status: 'idle', classroomId: user.classroomId ?? '' }).catch(() => {});
  }, [user, results, qs, startedAt, type, setId]);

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
  const finish = useCallback(async (res: Record<string, Mark>) => {
    if (!user || phaseRef.current !== 'running') return;
    go('done');
    setSaving(true);
    const t = tally(qs.map((q) => res[q.id] ?? 'x'));
    const score = t.rate;
    const sec = Math.round((Date.now() - startedAt) / 1000);
    // 次回の出題数（そのテストの問題数を上限に、満点なら減らす）
    const nc = set ? nextCount(pool.length, qs.length, t) : undefined;
    setFinalScore({ score, sec, nextCount: nc });
    try {
      const r = await saveResult(user.uid, config, qs, res, {
        type, setId, total: qs.length, correct: t.o, score, durationSec: sec, aborted: false,
        marks: { o: t.o, t: t.t, x: t.x }, points: t.points,
        startedAt, finishedAt: Date.now(),
      }, set ?? undefined, nc, user.role === 'trial' ? undefined : { name: user.displayName, classroomId: user.classroomId ?? '' });
      const fresh = set ? await getSet(user.uid, set.id) : null;
      setFinalScore({ score, sec, nextCount: nc, nextDue: fresh?.nextDue, fresh, becameWeak: r.becameWeak, graduated: r.graduated, finalFailed: r.finalFailed, becameSuperWeak: r.becameSuperWeak, leftWeak: r.leftWeak });
    } finally {
      setSaving(false);
      setPresence(user.uid, { name: user.displayName, status: 'idle', classroomId: user.classroomId ?? '' }).catch(() => {});
    }
  }, [user, qs, pool, startedAt, config, type, setId, set]);

  function start() {
    if (!user) return;
    setStartedAt(Date.now());
    setNow(Date.now());
    qStartRef.current = Date.now();
    go('running');
    setPresence(user.uid, {
      name: user.displayName, status: 'testing', testType: type, label, progress: `1/${qs.length}`, startedAt: Date.now(), classroomId: user.classroomId ?? '',
    }).catch(() => {});
  }

  /** 選択肢を押した：かかった時間で ○／△ を決める */
  function choose(choice: string) {
    if (picked) return;
    const q = qs[idx];
    const sec = (Date.now() - qStartRef.current) / 1000;
    setPicked({ choice, mark: grade(isChoiceCorrect(q, choice), sec), sec });
  }

  function next() {
    if (!picked) return;
    const q = qs[idx];
    const res = { ...results, [q.id]: picked.mark };
    setResults(res);
    setPicked(null);
    if (idx + 1 >= qs.length) finish(res);
    else {
      setIdx(idx + 1);
      qStartRef.current = Date.now();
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
        {type === 'review' && qs.length < pool.length && <p className="center small muted">全{pool.length}問から（前回の結果で数を調整しています）</p>}
        {finalCheck && <p className="center small"><b>最終チェック</b>：全部の問題を出します（{nChoices}択）</p>}
        {monthlyCheck && <p className="center small"><b>月1回の確認</b>：全部の問題を<b>8択</b>で出します</p>}
        <div className="notice">
          <b>🔒 1回のテストは集中して解こう</b>
          <p>テスト中に画面を移動する（ホームに戻る・他のアプリを開く・戻るボタン）と、<b>最初からやり直し</b>になっちゃうよ。</p>
        </div>
        <div className="card stack grading">
          <b>{nChoices}択・採点のしかた</b>
          <table>
            <tbody>
              {GRADING.map((g) => <tr key={g.mark}><td className={`mark m-${g.mark}`}>{g.mark}</td><td>{g.label}</td><td>{g.point}点</td></tr>)}
            </tbody>
          </table>
          <p className="small muted">△は点数では0.5点ですが、覚えたかどうかの判定では不正解として扱います。{SLOW_SEC}秒以内に押せるように覚えよう。</p>
        </div>
        <button className="btn primary big" onClick={start}>スタート</button>
        <button className="link" onClick={() => nav(-1)}>やめる</button>
      </div>
    );

  if (phase === 'done' && finalScore) {
    const t = tally(qs.map((q) => results[q.id] ?? 'x'));
    const notO = qs.filter((q) => results[q.id] !== 'o');
    const pct = Math.round(finalScore.score * 100);
    // 復習はどのモードも写真のサイクル（合格ライン70%）、まとめ・苦手は強度の合格ライン
    const passRate = set ? cycleOf(config.dailyCycle).passRate : config.passRate;
    const passed = finalScore.score >= passRate;
    const mode = set?.mode || 'daily';
    const sameDay = mode === 'pretest' && !!set?.testDay && set.cycleStart === set.testDay;
    const nd = finalScore.nextDue;
    const fresh = finalScore.fresh;
    const finalDay = set && mode !== 'pretest' && !fresh?.monthly ? dailyFinalDay({ cycleStart: fresh?.cycleStart || set.cycleStart || todayJST() }, config.dailyCycle) : null;
    return (
      <div className="test-card stack">
        <h1>結果</h1>
        <p className={`big-num ${passed ? 'ok' : 'ng'}`}>{pct}<small>%</small></p>
        <div className="mark-counts">
          <div><span className="mark m-○">○</span><b>{t.o}</b></div>
          <div><span className="mark m-△">△</span><b>{t.t}</b></div>
          <div><span className="mark m-×">×</span><b>{t.x}</b></div>
        </div>
        <p className="center muted">{t.points}点 / {t.total}点・{formatDuration(finalScore.sec)}</p>
        {finalScore.nextCount && finalScore.nextCount !== qs.length && !finalScore.graduated && (
          <p className="center small">次回は <b>{finalScore.nextCount}問</b>（{finalScore.nextCount < qs.length ? '満点だったので減らします' : '少し増やします'}）</p>
        )}
        {finalScore.graduated ? (
          <p className="center notice">🎉 <b>最終チェック合格！</b> この問題セットは覚えたので終わりです。</p>
        ) : finalScore.finalFailed ? (
          <p className="notice">📝 最終チェックは{Math.round(passRate * 100)}%に届かなかったよ。<b>下の間違えた問題をノートに書き出そう。</b>
            {mode !== 'pretest' && <>間違えた問題は<b>苦手リスト</b>に入れました。</>}
            {mode === 'exam' && <>この問題セットは<b>もう一度3週間のサイクル</b>で回します。</>}
            <br /><span className="small muted">先生にも知らせました。</span></p>
        ) : set && nd && fresh?.monthly ? (
          <p className="center notice">🏅 {set.monthly ? '月1回の確認も合格！' : <><b>最終チェック合格！</b> ここからは<b>月1回の確認（8択）</b>になります。</>}
            <br />次回は <b>{nd.slice(5).replace('-', '/')}</b>
            <br /><span className="small muted">もう完璧に覚えたら「登録した問題」から消せます。</span></p>
        ) : set && nd && sameDay ? (
          <p className="center">
            {passed ? 'いいね！' : `${Math.round(passRate * 100)}%に届かなかったので、もう一度。`}
            今日のうちに <b>あと{Math.max(1, SAME_DAY_ROUNDS - (fresh?.stage ?? 0))}回</b>。
            <br /><span className="small muted">{fresh?.nextAt ? `${hhmm(fresh.nextAt)}ごろ（${SAME_DAY_GAP_MIN}分あけて）` : '少し時間をあけて'}もう一度やろう。</span>
          </p>
        ) : set && nd && (
          <p className="center">
            {passed ? '合格！' : `${Math.round(passRate * 100)}%に届かなかったので、もう一度。`}
            次回は <b>{nd.slice(5).replace('-', '/')}</b>
            {finalDay && (nd === finalDay ? <>（最終チェック）</> : <><br /><span className="small muted">最終チェック {finalDay.slice(5).replace('-', '/')}</span></>)}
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
        {notO.length > 0 && (
          <>
            <h2>×・△の問題</h2>
            <ol className="qlist">
              {notO.map((q) => <li key={q.id}><span className={`mark m-${results[q.id] === 't' ? '△' : '×'}`}>{results[q.id] === 't' ? '△' : '×'}</span> {q.question}<br /><span className="answer">{q.answer}</span></li>)}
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
  const qSec = Math.max(0, (now - qStartRef.current) / 1000);
  return (
    <div className="test-run">
      <div className="test-head">
        <span>{idx + 1} / {qs.length}</span>
        <span>⏱ {formatDuration(elapsed)}</span>
      </div>
      <div className="progress"><div style={{ width: `${(idx / qs.length) * 100}%` }} /></div>
      {/* 6秒の目安（押すまで減っていく） */}
      <div className={`qtimer ${picked || qSec < SLOW_SEC ? '' : 'over'}`}>
        <div style={{ width: `${picked ? 0 : Math.max(0, 100 - (qSec / SLOW_SEC) * 100)}%` }} />
      </div>
      <div className="test-q">{q.question}</div>

      <div className="choices">
        {choices.map((c) => {
          const right = isChoiceCorrect(q, c);
          const cls = !picked ? '' : right ? 'right' : c === picked.choice ? 'wrong' : 'dim';
          return <button key={c} className={`choice ${cls}`} onClick={() => choose(c)} disabled={!!picked}>{c}</button>;
        })}
      </div>

      {picked && (
        <>
          <div className={`test-a ${picked.mark === 'o' ? 'ok' : picked.mark === 't' ? 'slow' : 'ng'}`}>
            {picked.mark === 'o' ? '○ 正解' : picked.mark === 't' ? `△ 正解（${picked.sec.toFixed(1)}秒）` : '× 不正解'}
            {picked.mark !== 'o' && <><br /><small>答え：{q.answer}</small></>}
          </div>
          <button className="btn primary big" autoFocus onClick={next}>{idx + 1 >= qs.length ? '結果を見る' : '次へ'}</button>
        </>
      )}
    </div>
  );
}
