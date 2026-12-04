export type Role = 'student' | 'admin';

export interface UserDoc {
  uid: string;
  displayName: string;
  email: string;
  role: Role;
  notifyHours: number[];
  fcmTokens: string[];
  installed: boolean;
  createdAt: number;
  lastActiveAt: number;
  /** 管理者一覧用の要約（各テスト後に更新） */
  summary?: {
    lastAttemptAt?: number;
    lastDoneDay?: string;
    weakCount?: number;
    nextDue?: string;
  };
}

export interface QuizSet {
  id: string;
  title: string;
  subject: string;
  image?: string; // 圧縮した写真（data URL）
  createdAt: number;
  stage: number;
  nextDue: string;
  lastScore: number | null;
  lastDoneDay: string | null;
  reviewCount: number;
  notifyCount: number;
}

export interface Question {
  id: string;
  setId: string;
  subject: string;
  question: string;
  answer: string;
  missCount: number;
  correctCount: number;
  weak: boolean;
  createdAt: number;
}

export type TestType = 'review' | 'weekly' | 'weak';

export interface Attempt {
  id?: string;
  type: TestType;
  setId?: string;
  total: number;
  correct: number;
  score: number;
  durationSec: number;
  timeAttack: boolean;
  aborted: boolean;
  startedAt: number;
  finishedAt: number;
  day: string;
}

export interface Presence {
  uid: string;
  name: string;
  status: 'idle' | 'testing';
  testType?: TestType;
  label?: string;
  progress?: string;
  startedAt?: number;
  heartbeat: number;
}

export interface AdminAlert {
  id: string;
  uid: string;
  name: string;
  day: string;
  kind: 'not_done' | 'aborted';
  dueCount: number;
  createdAt: number;
  read: boolean;
}
