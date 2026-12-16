import {
  collection, doc, getDoc, getDocs, setDoc, updateDoc, addDoc, deleteDoc, query, where, writeBatch,
  onSnapshot, orderBy, limit, arrayUnion, increment,
} from 'firebase/firestore';
import { db } from '../firebase';
import { AppConfig, DEFAULT_CONFIG } from './config';
import { todayJST } from './date';
import { applyAnswer } from './srs';
import { initialFor, isActive, scheduleAfter } from '../shared/modes.js';
import type { SetMode, Attempt, Presence, Question, QuizSet, UserDoc, AdminAlert, TestType, StudyEvent, DailyRecord, IntensityLog } from './types';
import { levelOf, rescheduleSet } from '../shared/levels.js';
import { backToDigital } from '../shared/memory.js';

const setsCol = (uid: string) => collection(db, 'users', uid, 'sets');
const qCol = (uid: string) => collection(db, 'users', uid, 'questions');

export async function loadConfig(): Promise<AppConfig> {
  try {
    const snap = await getDoc(doc(db, 'config', 'app'));
    return { ...DEFAULT_CONFIG, ...(snap.exists() ? (snap.data() as Partial<AppConfig>) : {}) };
  } catch {
    return DEFAULT_CONFIG;
  }
}

/** ログインした人のユーザー情報。まだなければ null（教室コードを入れて生徒になる） */
export async function ensureUser(uid: string): Promise<UserDoc | null> {
  const ref = doc(db, 'users', uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  await updateDoc(ref, { lastActiveAt: Date.now() });
  return { ...(snap.data() as UserDoc), uid };
}

/** 教室コードは大文字・空白なしで扱う */
export const normalizeClassCode = (s: string) => s.normalize('NFKC').replace(/\s/g, '').toUpperCase();

/**
 * 教室コードを入れて生徒として登録する。
 * コードが正しいかはセキュリティルールが secrets/classCode と照らして判断する（生徒はコードを読めない）
 */
export async function joinClass(uid: string, email: string, displayName: string, code: string): Promise<UserDoc> {
  const u: UserDoc & { classCode: string } = {
    uid, email, displayName: displayName.trim() || email.split('@')[0], role: 'student',
    notifyHours: DEFAULT_CONFIG.defaultNotifyHours, fcmTokens: [], installed: false,
    createdAt: Date.now(), lastActiveAt: Date.now(), classCode: normalizeClassCode(code),
  };
  await setDoc(doc(db, 'users', uid), u);
  return u;
}

/** 教室コード（管理者だけが読み書きできる） */
export async function getClassCode(): Promise<string> {
  const snap = await getDoc(doc(db, 'secrets', 'classCode'));
  return snap.exists() ? (snap.data().code as string) : '';
}
export const setClassCode = (code: string) =>
  setDoc(doc(db, 'secrets', 'classCode'), { code: normalizeClassCode(code), updatedAt: Date.now() });

export const updateUser = (uid: string, data: Partial<UserDoc>) => updateDoc(doc(db, 'users', uid), data as any);
export const addFcmToken = (uid: string, token: string) =>
  updateDoc(doc(db, 'users', uid), { fcmTokens: arrayUnion(token) });

export async function listSets(uid: string): Promise<QuizSet[]> {
  const snap = await getDocs(query(setsCol(uid), orderBy('nextDue')));
  return snap.docs.map((d) => ({ ...(d.data() as QuizSet), id: d.id }));
}

export async function getSet(uid: string, setId: string): Promise<QuizSet | null> {
  const s = await getDoc(doc(setsCol(uid), setId));
  return s.exists() ? { ...(s.data() as QuizSet), id: s.id } : null;
}

export async function listQuestions(uid: string, filter?: { setId?: string; weak?: boolean }): Promise<Question[]> {
  const conds = [];
  if (filter?.setId) conds.push(where('setId', '==', filter.setId));
  if (filter?.weak !== undefined) conds.push(where('weak', '==', filter.weak));
  const snap = await getDocs(query(qCol(uid), ...conds));
  // テスト前用の期間が終わった問題は出さない
  return snap.docs.map((d) => ({ ...(d.data() as Question), id: d.id })).filter((q) => !q.archived);
}

export async function createSet(
  uid: string, cfg: AppConfig,
  input: { title: string; subject: string; image?: string; mode: SetMode; testDay?: string; items: { question: string; answer: string }[] },
): Promise<string> {
  const today = todayJST();
  const sched = initialFor(input.mode, today, cfg.intervals, input.testDay);
  const setRef = doc(setsCol(uid));
  const batch = writeBatch(db);
  const set: Omit<QuizSet, 'id'> = {
    title: input.title, subject: input.subject, createdAt: Date.now(),
    stage: sched.stage, nextDue: sched.nextDue, lastScore: null, lastDoneDay: null,
    ...(input.mode !== 'exam' ? { cycleStart: sched.cycleStart, lastPass: false } : {}),
    reviewCount: 0, notifyCount: 0, activeCount: input.items.length, mode: input.mode,
    ...(input.mode === 'pretest' && input.testDay ? { testDay: input.testDay } : {}),
    ...(input.image ? { image: input.image } : {}),
  };
  batch.set(setRef, set);
  for (const it of input.items) {
    const q: Omit<Question, 'id'> = {
      setId: setRef.id, subject: input.subject, question: it.question, answer: it.answer,
      missCount: 0, correctCount: 0, weak: false, createdAt: Date.now(),
    };
    batch.set(doc(qCol(uid)), q);
  }
  await batch.commit();
  await refreshSummary(uid, false);
  return setRef.id;
}

export async function deleteSet(uid: string, setId: string) {
  const qs = await listQuestions(uid, { setId });
  const batch = writeBatch(db);
  qs.forEach((q) => batch.delete(doc(qCol(uid), q.id)));
  batch.delete(doc(setsCol(uid), setId));
  await batch.commit();
  await refreshSummary(uid, false);
}

/** テスト終了時：各問題の成績・セットの次回予定・受験記録・要約をまとめて保存 */
export async function saveResult(
  uid: string, cfg: AppConfig, questions: Question[], results: Record<string, boolean>,
  attempt: Omit<Attempt, 'id' | 'day'>, set?: QuizSet,
) {
  const today = todayJST();
  const batch = writeBatch(db);
  const becameWeak = new Set<string>();
  const weakNow = new Map<string, boolean>();
  const result = { becameWeak: 0, graduated: false, finalFailed: false, becameSuperWeak: 0, leftWeak: 0 };
  const sched = set && attempt.type === 'review'
    ? (scheduleAfter(set, attempt.score, today, cfg.intervals, cfg.passRate, cfg.dailyCycle) as Partial<QuizSet> & {
        nextDue: string; graduated: boolean; finished?: boolean; final?: string; finalFailed?: boolean; keepOut?: boolean })
    : null;
  for (const q of questions) {
    if (!(q.id in results)) continue;
    const st = applyAnswer(q, results[q.id], cfg);
    // 日頃用の最終チェックで70%未満：間違えた問題は苦手リストへ
    if (sched?.finalFailed && !sched.keepOut && !results[q.id] && !st.weak) { st.weak = true; st.weakMiss = 0; }
    if (st.weak && !q.weak) becameWeak.add(q.id);
    if (st.superWeak && !q.superWeak) result.becameSuperWeak += 1;
    if (!st.weak && q.weak) result.leftWeak += 1;
    weakNow.set(q.id, st.weak);
    batch.update(doc(qCol(uid), q.id), { ...st });
  }
  if (set && sched) {
    const { finished, final, keepOut, ...rest } = sched;
    // 苦手リストに入った問題は普段の復習から外す
    const all = await listQuestions(uid, { setId: set.id });
    const activeCount = all.filter((q) => !(weakNow.get(q.id) ?? q.weak)).length;
    batch.update(doc(setsCol(uid), set.id), {
      ...rest, lastScore: attempt.score, lastDoneDay: today, reviewCount: increment(1), notifyCount: 0, activeCount,
      ...(sched.graduated ? { graduatedAt: today } : {}),
      ...(sched.finalFailed ? { finalFailedAt: today } : {}),
    });
    result.graduated = !!sched.graduated;
    result.finalFailed = !!sched.finalFailed;
  }
  batch.set(doc(collection(db, 'users', uid, 'attempts')), { ...attempt, day: today });
  await batch.commit();
  await refreshSummary(uid, true);
  result.becameWeak = becameWeak.size;
  return result;
}

/** 超苦手（ノートで暗記）→ 覚えたらアプリの苦手リストで確認に戻す */
export async function returnToDigital(uid: string, qid: string) {
  await updateDoc(doc(qCol(uid), qid), backToDigital());
}

export async function recordAbort(uid: string, attempt: Omit<Attempt, 'id' | 'day'>) {
  await addDoc(collection(db, 'users', uid, 'attempts'), { ...attempt, aborted: true, day: todayJST() });
}

/** 管理者一覧用の要約を更新（未実施判定は summary.nextDue <= 今日） */
export async function refreshSummary(uid: string, attempted: boolean) {
  const [sets, weak] = await Promise.all([listSets(uid), listQuestions(uid, { weak: true })]);
  const active = sets.filter(isActiveSet);
  const summary: Record<string, unknown> = {
    'summary.weakCount': weak.length,
    'summary.nextDue': active[0]?.nextDue ?? null,
    lastActiveAt: Date.now(),
  };
  if (attempted) {
    summary['summary.lastAttemptAt'] = Date.now();
    summary['summary.lastDoneDay'] = todayJST();
  }
  await updateDoc(doc(db, 'users', uid), summary);
}

/** 苦手以外の問題が残っているセットだけが普段の復習対象（古いデータは activeCount 無し） */
export const isActiveSet = (s: QuizSet) => isActive(s, todayJST());

// ---- リアルタイム実施状況 ----
export async function setPresence(uid: string, p: Omit<Presence, 'uid' | 'heartbeat'>) {
  await setDoc(doc(db, 'presence', uid), { ...p, uid, heartbeat: Date.now() });
}
export async function heartbeat(uid: string, progress: string) {
  await updateDoc(doc(db, 'presence', uid), { heartbeat: Date.now(), progress });
}

// ---- 管理者 ----
export function watchStudents(cb: (u: UserDoc[]) => void) {
  return onSnapshot(query(collection(db, 'users'), where('role', '==', 'student')), (s) =>
    cb(s.docs.map((d) => ({ ...(d.data() as UserDoc), uid: d.id }))));
}
export function watchPresence(cb: (p: Presence[]) => void) {
  return onSnapshot(collection(db, 'presence'), (s) => cb(s.docs.map((d) => d.data() as Presence)));
}
export function watchAlerts(cb: (a: AdminAlert[]) => void) {
  return onSnapshot(query(collection(db, 'adminAlerts'), orderBy('createdAt', 'desc'), limit(200)), (s) =>
    cb(s.docs.map((d) => ({ ...(d.data() as AdminAlert), id: d.id }))));
}
export const markRemindedAt = (uid: string) => updateDoc(doc(db, 'users', uid), { lastRemindedAt: Date.now() });
export const markAlertRead = (id: string) => updateDoc(doc(db, 'adminAlerts', id), { read: true });

export async function listAttempts(uid: string, n = 30): Promise<Attempt[]> {
  const snap = await getDocs(query(collection(db, 'users', uid, 'attempts'), orderBy('finishedAt', 'desc'), limit(n)));
  return snap.docs.map((d) => ({ ...(d.data() as Attempt), id: d.id }));
}

export async function reportAbortToAdmin(uid: string, name: string, type: TestType) {
  // 途中離脱も管理者に見えるよう残す（生徒は作成のみ可能、ルールで制限）
  await addDoc(collection(db, 'adminAlerts'), {
    uid, name, day: todayJST(), kind: 'aborted', dueCount: 0, createdAt: Date.now(), read: false, testType: type,
  });
}

// ---- テスト週間・入試 ----
const evCol = (uid: string) => collection(db, 'users', uid, 'events');
export async function listEvents(uid: string): Promise<StudyEvent[]> {
  const snap = await getDocs(query(evCol(uid), orderBy('start')));
  return snap.docs.map((d) => ({ ...(d.data() as StudyEvent), id: d.id }));
}
export const addEvent = (uid: string, e: Omit<StudyEvent, 'id' | 'createdAt'>) =>
  addDoc(evCol(uid), { ...e, createdAt: Date.now() });
export const removeEvent = (uid: string, id: string) => deleteDoc(doc(evCol(uid), id));

// ---- 習慣データ ----
export async function listDaily(uid: string, from: string, to: string): Promise<DailyRecord[]> {
  const snap = await getDocs(query(collection(db, 'users', uid, 'daily'), where('day', '>=', from), where('day', '<=', to), orderBy('day')));
  return snap.docs.map((d) => d.data() as DailyRecord);
}

// ---- 暗記の強度 ----
export async function listIntensityLog(uid: string, n = 30): Promise<IntensityLog[]> {
  const snap = await getDocs(query(collection(db, 'users', uid, 'intensityLog'), orderBy('at', 'desc'), limit(n)));
  return snap.docs.map((d) => ({ ...(d.data() as IntensityLog), id: d.id }));
}

/** 管理者が強度を決める（固定期限つき）。履歴を残し、問題セットの次回日を新しい強度で引き直す */
export async function setIntensityByAdmin(
  uid: string, cfg: AppConfig & { levels?: Record<number, unknown> }, prevLevel: number | null,
  level: number, reason: string, lockedUntil: string | null,
) {
  const today = todayJST();
  const intensity = { level, source: 'admin' as const, reason, decidedAt: Date.now(), lockedUntil };
  await updateDoc(doc(db, 'users', uid), { intensity });
  await addDoc(collection(db, 'users', uid, 'intensityLog'), {
    at: Date.now(), day: today, level, prevLevel, source: 'admin', reason, lockedUntil,
  });
  if (prevLevel !== level) await rescheduleAll(uid, levelOf(cfg.levels, level).intervals);
}

/** 固定を外して AI の判断に戻す（翌日の集計から反映） */
export async function unlockIntensity(uid: string) {
  await updateDoc(doc(db, 'users', uid), { 'intensity.lockedUntil': null, 'intensity.source': 'rule' });
}

export async function rescheduleAll(uid: string, intervals: number[]) {
  const today = todayJST();
  const sets = await listSets(uid);
  const batch = writeBatch(db);
  for (const s of sets) {
    const nd = rescheduleSet(s, intervals, today, todayJST(s.createdAt));
    if (nd !== s.nextDue) batch.update(doc(setsCol(uid), s.id), { nextDue: nd });
  }
  await batch.commit();
  await refreshSummary(uid, false);
}

// ---- 講師アカウント ----
export function watchStaff(cb: (u: UserDoc[]) => void) {
  return onSnapshot(query(collection(db, 'users'), where('role', 'in', ['teacher', 'disabled'])), (s) =>
    cb(s.docs.map((d) => ({ ...(d.data() as UserDoc), uid: d.id }))));
}

/** 講師のユーザー情報を作る（認証アカウントは createAccountAsAdmin で作成済み） */
export async function createTeacherDoc(uid: string, email: string, displayName: string) {
  const u: UserDoc = {
    uid, email, displayName, role: 'teacher', notifyHours: [], fcmTokens: [], installed: false,
    createdAt: Date.now(), lastActiveAt: 0,
  };
  await setDoc(doc(db, 'users', uid), u);
}

export const setRole = (uid: string, role: 'teacher' | 'disabled') => updateDoc(doc(db, 'users', uid), { role });
