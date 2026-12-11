import { LEARNING_LESSONS } from '@/content/calculus-curriculum';

export const LEARNING_STORAGE_KEY = 'mathviz.learning.v1';
export const ANSWER_MAX_LENGTH = 4000;
const STORAGE_MAX_LENGTH = 1_000_000;
const lessonIds = new Set(LEARNING_LESSONS.map(lesson => lesson.id));

export type LearningRating = 'again' | 'uncertain' | 'understood';
export interface LessonProgress {
  draft: string;
  submittedAnswer: string | null;
  rating: LearningRating | null;
}
export interface LearningState {
  version: 1;
  lastLessonId: string | null;
  lessons: Record<string, LessonProgress>;
}
export type LearningAction =
  | { type: 'select'; lessonId: string }
  | { type: 'draft'; lessonId: string; value: string }
  | { type: 'submit'; lessonId: string }
  | { type: 'rate'; lessonId: string; rating: LearningRating };
export type SaveResult = { ok: true } | { ok: false; message: string };
export type ReadResult = { ok: true; state: LearningState } | { ok: false; state: LearningState; message: string };

export const RATING_LABELS: Record<LearningRating, string> = {
  again: '需再练', uncertain: '不确定', understood: '已理解',
};

export function emptyLearningState(): LearningState {
  return { version: 1, lastLessonId: null, lessons: {} };
}

export function getLessonProgress(state: LearningState, lessonId: string): LessonProgress {
  return lessonIds.has(lessonId) && Object.hasOwn(state.lessons, lessonId)
    ? state.lessons[lessonId]
    : { draft: '', submittedAnswer: null, rating: null };
}

export function hasSubmittedAnswer(progress: LessonProgress): boolean {
  return progress.submittedAnswer !== null && !!progress.draft.trim()
    && progress.draft === progress.submittedAnswer;
}

export function lessonProgressLabel(progress: LessonProgress): string {
  if (!hasSubmittedAnswer(progress)) {
    if (progress.submittedAnswer !== null) return '已修改，待重提';
    return progress.draft.trim() ? '草稿未提交' : '未作答';
  }
  return progress.rating ? RATING_LABELS[progress.rating] : '已提交，待自评';
}

function isRating(value: unknown): value is LearningRating {
  return value === 'again' || value === 'uncertain' || value === 'understood';
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function parseLearningState(input: unknown): LearningState | null {
  if (!object(input) || input.version !== 1 || !object(input.lessons)
    || (input.lastLessonId !== null && typeof input.lastLessonId !== 'string')) return null;
  const state = emptyLearningState();
  state.lastLessonId = typeof input.lastLessonId === 'string' && lessonIds.has(input.lastLessonId)
    ? input.lastLessonId : null;
  for (const [id, row] of Object.entries(input.lessons)) {
    // 旧课程、未知键及原型键不进入持久化状态。
    if (!lessonIds.has(id)) continue;
    if (!object(row) || typeof row.draft !== 'string' || row.draft.length > ANSWER_MAX_LENGTH
      || (row.submittedAnswer !== null && (typeof row.submittedAnswer !== 'string'
        || !row.submittedAnswer.trim() || row.submittedAnswer.length > ANSWER_MAX_LENGTH))
      || (row.rating !== null && !isRating(row.rating))) return null;
    const progress: LessonProgress = {
      draft: row.draft, submittedAnswer: row.submittedAnswer as string | null,
      rating: row.rating as LearningRating | null,
    };
    if (!hasSubmittedAnswer(progress)) progress.rating = null;
    state.lessons[id] = progress;
  }
  return state;
}

export function updateLearningState(state: LearningState, action: LearningAction): LearningState {
  if (!lessonIds.has(action.lessonId)) return state;
  if (action.type === 'select') return state.lastLessonId === action.lessonId ? state : { ...state, lastLessonId: action.lessonId };
  const current = getLessonProgress(state, action.lessonId);
  let next: LessonProgress;
  if (action.type === 'draft') {
    if (action.value.length > ANSWER_MAX_LENGTH || action.value === current.draft) return state;
    // 编辑即失效；清空提交标记，避免改回旧文案时绕过重新提交。
    next = { draft: action.value, submittedAnswer: null, rating: null };
  } else if (action.type === 'submit') {
    if (!current.draft.trim() || current.draft.length > ANSWER_MAX_LENGTH || hasSubmittedAnswer(current)) return state;
    next = { ...current, submittedAnswer: current.draft, rating: null };
  } else {
    if (!hasSubmittedAnswer(current) || !isRating(action.rating) || current.rating === action.rating) return state;
    next = { ...current, rating: action.rating };
  }
  return { ...state, lessons: { ...state.lessons, [action.lessonId]: next } };
}

export function readLearningState(storage: Pick<Storage, 'getItem'>): ReadResult {
  try {
    const text = storage.getItem(LEARNING_STORAGE_KEY);
    if (text === null) return { ok: true, state: emptyLearningState() };
    const state = text.length <= STORAGE_MAX_LENGTH ? parseLearningState(JSON.parse(text)) : null;
    if (state) return { ok: true, state };
    return { ok: false, state: emptyLearningState(), message: '本地学习记录版本或内容无效，未载入旧记录；当前仍可作答。' };
  } catch {
    return { ok: false, state: emptyLearningState(), message: '本地学习记录读取失败或内容无效，当前仍可作答；请勿依赖刷新保留。' };
  }
}

export function writeLearningState(storage: Pick<Storage, 'setItem'>, state: LearningState): SaveResult {
  try {
    const valid = parseLearningState(state);
    if (!valid) return { ok: false, message: '学习记录保存失败：内容超出限制，请保留页面。' };
    const text = JSON.stringify(valid);
    if (text.length > STORAGE_MAX_LENGTH) return { ok: false, message: '学习记录保存失败：内容超出限制，请保留页面。' };
    storage.setItem(LEARNING_STORAGE_KEY, text);
    return { ok: true };
  } catch {
    return { ok: false, message: '学习记录保存失败，回答仅保留在本次页面；请重试保存，暂勿刷新或关闭。' };
  }
}

export function removeLearningState(storage: Pick<Storage, 'removeItem'>): SaveResult {
  try {
    storage.removeItem(LEARNING_STORAGE_KEY);
    return { ok: true };
  } catch {
    return { ok: false, message: '学习记录移除失败，本机原记录仍可能存在。' };
  }
}
