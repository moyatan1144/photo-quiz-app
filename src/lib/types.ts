/** admin=管理者（教室アカウント）、teacher=講師（閲覧のみ）、disabled=停止中 */
/** owner=管理者（全教室） admin=教室 teacher=講師（教室を見るだけ） student=生徒 disabled=停止 */
export type Role = 'owner' | 'student' | 'admin' | 'teacher' | 'disabled' | 'trial';

export interface UserDoc {
  uid: string;
  displayName: string;
  email: string;
  role: Role;
  /** 体験：使える期限（登録から7日） */
  trialEndsAt?: number;
  /** 暗記モード：テストモードのテスト日（この日まではテストモード。null/無し＝日常モード） */
  testModeUntil?: string | null;
  /** 所属する教室（管理者は持たない。以前からの生徒・講師は管理者が教室に入れるまで空） */
  classroomId?: string;
  /** 登録に使ったコード */
  joinCode?: string;
  notifyHours: number[];
  fcmTokens: string[];
  installed: boolean;
  /** 使えるモード（管理者が許可。未設定は日頃用・テスト前用） */
  allowedModes?: SetMode[];
  /** 学年（今は使っていない。中1=7…高3=12、0=その他）と、それを設定した年度 */
  grade?: number;
  gradeYear?: number;
  createdAt: number;
  lastActiveAt: number;
  /** 管理者一覧用の要約（各テスト後に更新） */
  summary?: {
    lastAttemptAt?: number;
    lastDoneDay?: string;
    weakCount?: number;
    /** 苦手以外が残っている問題セットの中で一番早い復習日。今日以前なら未実施 */
    nextDue?: string | null;
  };
  /** 管理者が最後に通知を送った時刻 */
  lastRemindedAt?: number;
  /** 実施スコア（毎日の集計で更新） */
  score?: number | null;
  scoreDay?: string;
  /** 暗記の強度 */
  intensity?: Intensity;
  /** AI の最新の提案（管理者が固定している間も記録） */
  aiSuggestion?: { level: number; reason: string; day: string; source: 'ai' | 'rule' };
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
  /** 未実施通知を送った回数（実施するとリセット、上限で止める） */
  notifyCount: number;
  /** 苦手リスト以外の問題数。0 になったら普段の復習から外れる */
  activeCount: number;
  /** モード：日頃用／テスト前用／受験用（古いデータは日頃用） */
  mode?: SetMode;
  /** テスト前用：テスト日（この日が終わったら消える） */
  testDay?: string;
  /** 日頃用：覚えた（以降は復習に出ない） */
  graduated?: boolean;
  graduatedAt?: string;
  /** テスト前用：期間が終わった */
  archived?: boolean;
  /** 日頃用：サイクルの起点（作成日）。最終チェックはこの日から dailyCycle.finalDay 日目 */
  cycleStart?: string;
  /** 日頃用：前回が70%以上だったか（2回続けて70%以上なら最終チェックまで出さない） */
  lastPass?: boolean;
  /** 次回の出題数（満点が続くと減る。無ければ全部） */
  nextCount?: number;
  /** 受験用：サイクルを覚えたあとの月1回の確認中 */
  monthly?: boolean;
  monthlyCount?: number;
  /** 受験用：覚えて不要になったので生徒が消した */
  retired?: boolean;
  retiredAt?: string;
  /** 受験用：最終チェックで70%未満だった日（セットは新しいサイクルで続く） */
  lastCycleFailedAt?: string;
  /** テスト前用の当日：次の回を受けられる時刻（時間をあける） */
  nextAt?: number;
  /** 日頃用：最終チェックで70%未満だった（書き出し・苦手リストへ。復習からは外れる） */
  finalFailed?: boolean;
  finalFailedAt?: string;
}

export type SetMode = 'daily' | 'pretest' | 'exam';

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
  /** テスト前用の期間が終わった問題（まとめテスト・苦手からも外す） */
  archived?: boolean;
  /** 直近の結果（新しいものが最後、最大5件）。5段階の評価に使う */
  recent?: boolean[];
  /** 苦手リストに入ってからのミス回数 */
  weakMiss?: number;
  /** 超苦手：アプリでは覚えられないと判断 → ノートで暗記（アプリの出題から外す） */
  superWeak?: boolean;
  /** 4択のまちがい選択肢（AIが作る。無ければほかの問題の答えで補う） */
  choices?: string[];
  /** 写真の中の小単元（セクション）名 */
  section?: string;
  /** 前回の採点（○=o・△=t・×=x）と出した時刻。出題数を減らすときの優先順に使う */
  lastMark?: Mark;
  lastAskedAt?: number;
}

/** 採点：○=o（6秒以内に正解）／△=t（正解・6秒以上）／×=x（不正解） */
export type Mark = 'o' | 't' | 'x';

export type TestType = 'review' | 'weekly' | 'weak';

export interface Attempt {
  id?: string;
  type: TestType;
  setId?: string;
  total: number;
  correct: number;
  score: number;
  durationSec: number;
  /** 以前のタイムアタック（今は使わない） */
  timeAttack?: boolean;
  /** ○・△・× の数と点数（△=0.5点）。score = points / total */
  marks?: { o: number; t: number; x: number };
  points?: number;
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
  classroomId?: string;
}

export interface AdminAlert {
  id: string;
  uid: string;
  name: string;
  day: string;
  kind: 'aborted' | 'low_score' | 'final_failed';
  /** final_failed：覚えられないままサイクルが終わったセットと、×・△だった問題（書き出し用） */
  setTitle?: string;
  mode?: SetMode;
  missed?: { q: string; a: string }[];
  /** 管理者へのプッシュ通知を送ったか（毎時の通知スクリプトが送る） */
  pushed?: boolean;
  score?: number;
  dueCount: number;
  createdAt: number;
  read: boolean;
  classroomId?: string;
}

export interface Classroom {
  id: string;
  name: string;
  createdAt: number;
}

/** 教室ごとのコード：admin=教室用 teacher=講師用 student=生徒用 */
export interface ClassroomCodes {
  admin: string;
  teacher: string;
  student: string;
  updatedAt?: number;
}

export interface Intensity {
  level: number;
  source: 'ai' | 'rule' | 'admin';
  reason: string;
  decidedAt: number;
  /** 管理者が固定した場合、この日まで AI は変更しない */
  lockedUntil?: string | null;
}

export interface IntensityLog {
  id?: string;
  at: number;
  day: string;
  level: number;
  prevLevel: number | null;
  source: 'ai' | 'rule' | 'admin';
  reason: string;
  lockedUntil?: string | null;
  features?: Record<string, unknown>;
}

/** 1日1件の習慣データ（毎日の集計で作成） */
export interface DailyRecord {
  day: string;
  dueSets: number;
  doneSets: number;
  sessions: number;
  aborted: number;
  answered: number;
  correct: number;
  accuracy: number | null;
  studySec: number;
  studyHours: number[];
  overdueSets: number;
  weakCount: number;
  score: number | null;
  level: number;
}

export interface StudyEvent {
  id: string;
  type: 'test' | 'exam';
  title: string;
  start: string;
  end: string;
  targetScore?: number | null;
  memo?: string;
  createdBy: 'student' | 'admin';
  createdAt: number;
}

/** 体験会コード（管理者が作る。joinCodes にも role: 'trial' で入る） */
export interface TrialCode {
  code: string;
  label: string;
  createdAt: number;
}
