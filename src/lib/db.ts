import {
  collection, doc, getDoc, getDocs, setDoc, updateDoc, addDoc, deleteDoc, query, where, writeBatch,
  onSnapshot, orderBy, limit, arrayUnion, increment, deleteField,
} from 'firebase/firestore';
import { db } from '../firebase';
import { AppConfig, DEFAULT_CONFIG } from './config';
import { todayJST } from './date';
import { applyAnswer } from './srs';
import { initialFor, isActive, scheduleAfter, trialEndsAtFrom } from '../shared/modes.js';
import { isRemembered } from '../shared/quiz.js';
import type { Role, Classroom, ClassroomCodes, SetMode, Attempt, Mark, Presence, Question, QuizSet, UserDoc, AdminAlert, TestType, StudyEvent, DailyRecord, IntensityLog, TrialCode } from './types';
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

/** コードを見間違えにくい文字だけで作る（0/O・1/I は使わない） */
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function randomCode(n = 6) {
  const a = new Uint32Array(n);
  crypto.getRandomValues(a);
  return Array.from(a, (x) => CODE_CHARS[x % CODE_CHARS.length]).join('');
}

/** コードから教室と立場を調べる（無ければ null） */
export async function lookupCode(code: string): Promise<{ classroomId: string; role: Role } | null> {
  const c = normalizeClassCode(code);
  if (!c) return null;
  const snap = await getDoc(doc(db, 'joinCodes', c));
  return snap.exists() ? (snap.data() as { classroomId: string; role: Role }) : null;
}

/**
 * コードを入れて登録する（生徒用・教室用・講師用）。
 * allowed：その入口で登録できる立場。コードが正しいかは最後にセキュリティルールでも確かめる
 */
export async function joinWithCode(
  uid: string, email: string, displayName: string, code: string, allowed: string[],
): Promise<UserDoc> {
  const c = normalizeClassCode(code);
  const found = await lookupCode(c);
  if (!found || !allowed.includes(found.role)) throw new Error('code');
  const u: UserDoc = {
    uid, email, displayName: displayName.trim() || email.split('@')[0], role: found.role,
    classroomId: found.classroomId, joinCode: c,
    notifyHours: found.role === 'student' || found.role === 'trial' ? DEFAULT_CONFIG.defaultNotifyHours : [], fcmTokens: [], installed: false,
    createdAt: Date.now(), lastActiveAt: Date.now(),
    // 体験は登録から7日間だけ使える
    ...(found.role === 'trial' ? { trialEndsAt: trialEndsAtFrom(Date.now()) } : {}),
  };
  // コードは正しいが保存できないとき（古い画面のまま・電波など）はコード違いと区別する
  const timeout = new Promise<never>((_, ng) => setTimeout(() => ng(Object.assign(new Error('timeout'), { code: 'timeout' })), 15000));
  try {
    await Promise.race([setDoc(doc(db, 'users', uid), u), timeout]);
  } catch (e: any) {
    throw Object.assign(new Error('save'), { code: e?.code ?? 'unknown', detail: e?.message });
  }
  return u;
}

// ---- 教室 ----
export async function getClassroom(cid: string): Promise<Classroom | null> {
  const snap = await getDoc(doc(db, 'classrooms', cid));
  return snap.exists() ? { ...(snap.data() as Classroom), id: snap.id } : null;
}
export async function listClassrooms(): Promise<Classroom[]> {
  const snap = await getDocs(query(collection(db, 'classrooms'), orderBy('createdAt')));
  return snap.docs.map((d) => ({ ...(d.data() as Classroom), id: d.id }));
}
export const renameClassroom = (cid: string, name: string) => updateDoc(doc(db, 'classrooms', cid), { name });

/** 管理者：教室を作る（教室用・講師用・生徒用のコードも作る） */
export async function createClassroom(name: string): Promise<string> {
  const ref = doc(collection(db, 'classrooms'));
  for (let tries = 0; tries < 3; tries++) {
    const codes: ClassroomCodes = { admin: randomCode(), teacher: randomCode(), student: randomCode(), updatedAt: Date.now() };
    const batch = writeBatch(db);
    batch.set(ref, { name: name.trim() || '教室', createdAt: Date.now() });
    batch.set(doc(db, 'classroomCodes', ref.id), codes);
    for (const role of ['admin', 'teacher', 'student'] as const)
      batch.set(doc(db, 'joinCodes', codes[role]), { classroomId: ref.id, role, createdAt: Date.now() });
    try {
      await batch.commit();
      return ref.id;
    } catch (e) {
      if (tries === 2) throw e; // まれにコードがほかと重なったら作り直す
    }
  }
  return ref.id;
}

export async function getClassroomCodes(cid: string): Promise<ClassroomCodes | null> {
  const snap = await getDoc(doc(db, 'classroomCodes', cid));
  return snap.exists() ? (snap.data() as ClassroomCodes) : null;
}

/** コードを作り直す（前のコードでは登録できなくなる。登録済みの人はそのまま） */
export async function regenerateCode(cid: string, role: 'admin' | 'teacher' | 'student'): Promise<string> {
  const cur = await getClassroomCodes(cid);
  const next = randomCode();
  const batch = writeBatch(db);
  batch.set(doc(db, 'joinCodes', next), { classroomId: cid, role, createdAt: Date.now() });
  batch.update(doc(db, 'classroomCodes', cid), { [role]: next, updatedAt: Date.now() });
  if (cur?.[role]) batch.delete(doc(db, 'joinCodes', cur[role]));
  await batch.commit();
  return next;
}

/** 管理者：所属のない人（以前からの生徒・講師）を教室に入れる */
export const assignClassroom = (uid: string, cid: string) => updateDoc(doc(db, 'users', uid), { classroomId: cid });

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
  input: { title: string; subject: string; image?: string; mode: SetMode; testDay?: string; items: { question: string; answer: string; choices?: string[]; section?: string }[] },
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
      ...(it.choices?.length ? { choices: it.choices } : {}),
      ...(it.section ? { section: it.section } : {}),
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
  uid: string, cfg: AppConfig, questions: Question[], marks: Record<string, Mark>,
  attempt: Omit<Attempt, 'id' | 'day'>, set?: QuizSet, nextCount?: number,
  who?: { name: string; classroomId?: string },
) {
  // 覚えたかどうか（苦手リストなど）は ○ だけを正解として扱う（△は不正解）
  const results: Record<string, boolean> = Object.fromEntries(Object.entries(marks).map(([k, m]) => [k, isRemembered(m)]));
  const askedAt = Date.now();
  const today = todayJST();
  const batch = writeBatch(db);
  const becameWeak = new Set<string>();
  const weakNow = new Map<string, boolean>();
  const result = { becameWeak: 0, graduated: false, finalFailed: false, becameSuperWeak: 0, leftWeak: 0 };
  const sched = set && attempt.type === 'review'
    ? (scheduleAfter(set, attempt.score, today, cfg.intervals, cfg.passRate, cfg.dailyCycle) as Partial<QuizSet> & {
        nextDue: string; graduated: boolean; finished?: boolean; final?: string; finalFailed?: boolean; keepOut?: boolean; cycleFailed?: boolean })
    : null;
  for (const q of questions) {
    if (!(q.id in results)) continue;
    const st = applyAnswer(q, results[q.id], cfg);
    // 日頃用・受験用の最終チェックで70%未満：間違えた問題は苦手リストへ
    if (((sched?.finalFailed && !sched.keepOut) || sched?.cycleFailed) && !results[q.id] && !st.weak) { st.weak = true; st.weakMiss = 0; }
    if (st.weak && !q.weak) becameWeak.add(q.id);
    if (st.superWeak && !q.superWeak) result.becameSuperWeak += 1;
    if (!st.weak && q.weak) result.leftWeak += 1;
    weakNow.set(q.id, st.weak);
    batch.update(doc(qCol(uid), q.id), { ...st, lastMark: marks[q.id], lastAskedAt: askedAt });
  }
  if (set && sched) {
    const { finished, final, keepOut, cycleFailed, ...rest } = sched;
    // 苦手リストに入った問題は普段の復習から外す
    const all = await listQuestions(uid, { setId: set.id });
    const activeCount = all.filter((q) => !(weakNow.get(q.id) ?? q.weak)).length;
    batch.update(doc(setsCol(uid), set.id), {
      ...rest, lastScore: attempt.score, lastDoneDay: today, reviewCount: increment(1), notifyCount: 0, activeCount,
      ...(nextCount ? { nextCount } : {}),
      ...(sched.graduated ? { graduatedAt: today } : {}),
      ...(sched.finalFailed ? { finalFailedAt: today } : {}),
      ...(cycleFailed ? { lastCycleFailedAt: today } : {}),
      ...(rest.nextAt ? {} : { nextAt: deleteField() }),
    });
    result.graduated = !!sched.graduated;
    result.finalFailed = !!sched.finalFailed || !!cycleFailed;
    // 覚えられないままサイクルが終わった → 教室・管理者へ通知（×・△の問題の一覧つき）
    if (result.finalFailed && who) {
      const missed = questions.filter((q) => q.id in marks && marks[q.id] !== 'o').slice(0, 50).map((q) => ({ q: q.question, a: q.answer }));
      batch.set(doc(collection(db, 'adminAlerts')), {
        uid, name: who.name, day: today, kind: 'final_failed', dueCount: 0, createdAt: Date.now(), read: false, pushed: false,
        classroomId: who.classroomId ?? '', setTitle: set.title, mode: set.mode || 'daily', score: Math.round(attempt.score * 100), missed,
      });
    }
  }
  batch.set(doc(collection(db, 'users', uid, 'attempts')), { ...attempt, day: today });
  await batch.commit();
  await refreshSummary(uid, true);
  result.becameWeak = becameWeak.size;
  return result;
}

// ---- 体験会コード（管理者だけ。教室とは関係しない） ----
/** 体験会コードを作る（参加者みんなで同じコードを使う。登録した日から7日間） */
export async function createTrialCode(label: string): Promise<string> {
  for (let tries = 0; tries < 3; tries++) {
    const code = randomCode();
    const batch = writeBatch(db);
    batch.set(doc(db, 'joinCodes', code), { classroomId: '', role: 'trial', createdAt: Date.now() });
    batch.set(doc(db, 'trialCodes', code), { code, label: label.trim() || '体験会', createdAt: Date.now() });
    try { await batch.commit(); return code; } catch (e) { if (tries === 2) throw e; }
  }
  throw new Error('コードを作れませんでした');
}
export async function listTrialCodes(): Promise<TrialCode[]> {
  const snap = await getDocs(query(collection(db, 'trialCodes'), orderBy('createdAt', 'desc')));
  return snap.docs.map((d) => d.data() as TrialCode);
}
/** 体験会コードを止める（これから登録できなくなる。登録済みの人は期限まで使える） */
export async function deleteTrialCode(code: string) {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'joinCodes', code));
  batch.delete(doc(db, 'trialCodes', code));
  await batch.commit();
}

/** 受験用：覚えて不要になったセットを生徒が消す（記録は残す） */
export async function retireSet(uid: string, setId: string) {
  await updateDoc(doc(setsCol(uid), setId), { retired: true, retiredAt: todayJST() });
  await refreshSummary(uid, false);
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
  await setDoc(doc(db, 'presence', uid), { ...p, classroomId: p.classroomId ?? '', uid, heartbeat: Date.now() });
}
export async function heartbeat(uid: string, progress: string) {
  await updateDoc(doc(db, 'presence', uid), { heartbeat: Date.now(), progress });
}

// ---- 教室・管理者（cid の教室の分だけ。ルールで教室の外は読めない） ----
const toUsers = (s: { docs: { id: string; data: () => unknown }[] }) => s.docs.map((d) => ({ ...(d.data() as UserDoc), uid: d.id }));
export function watchStudents(cid: string, cb: (u: UserDoc[]) => void) {
  return onSnapshot(query(collection(db, 'users'), where('classroomId', '==', cid)), (s) =>
    cb(toUsers(s).filter((u) => u.role === 'student')));
}
/** 管理者：全員（所属なしの人を探す・教室ごとの人数） */
export function watchAllUsers(cb: (u: UserDoc[]) => void) {
  return onSnapshot(collection(db, 'users'), (s) => cb(toUsers(s)));
}
export function watchPresence(cid: string, cb: (p: Presence[]) => void) {
  return onSnapshot(query(collection(db, 'presence'), where('classroomId', '==', cid)), (s) => cb(s.docs.map((d) => d.data() as Presence)));
}
export function watchAlerts(cid: string, cb: (a: AdminAlert[]) => void) {
  return onSnapshot(query(collection(db, 'adminAlerts'), where('classroomId', '==', cid), orderBy('createdAt', 'desc'), limit(200)), (s) =>
    cb(s.docs.map((d) => ({ ...(d.data() as AdminAlert), id: d.id }))));
}
export const markRemindedAt = (uid: string) => updateDoc(doc(db, 'users', uid), { lastRemindedAt: Date.now() });
export const markAlertRead = (id: string) => updateDoc(doc(db, 'adminAlerts', id), { read: true });

export async function listAttempts(uid: string, n = 30): Promise<Attempt[]> {
  const snap = await getDocs(query(collection(db, 'users', uid, 'attempts'), orderBy('finishedAt', 'desc'), limit(n)));
  return snap.docs.map((d) => ({ ...(d.data() as Attempt), id: d.id }));
}

export async function reportAbortToAdmin(uid: string, name: string, type: TestType, classroomId = '') {
  // 途中離脱も教室に見えるよう残す（生徒は作成のみ可能、ルールで制限）
  await addDoc(collection(db, 'adminAlerts'), {
    uid, name, day: todayJST(), kind: 'aborted', dueCount: 0, createdAt: Date.now(), read: false, testType: type, classroomId,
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

// ---- 教室の先生（教室・講師） ----
export function watchStaff(cid: string, cb: (u: UserDoc[]) => void) {
  return onSnapshot(query(collection(db, 'users'), where('classroomId', '==', cid)), (s) =>
    cb(toUsers(s).filter((u) => u.role !== 'student')));
}
/** 講師の停止・再開 */
export const setRole = (uid: string, role: 'teacher' | 'disabled') => updateDoc(doc(db, 'users', uid), { role });
