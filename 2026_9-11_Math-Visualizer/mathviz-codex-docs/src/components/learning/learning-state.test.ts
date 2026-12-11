import { describe, expect, it, vi } from 'vitest';
import {
  ANSWER_MAX_LENGTH, LEARNING_STORAGE_KEY, emptyLearningState, getLessonProgress,
  hasSubmittedAnswer, parseLearningState, readLearningState, removeLearningState,
  updateLearningState, writeLearningState,
} from './learning-state';

const id = 'limit-sinc';
const other = 'function-parameters';

function storage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    key: index => [...values.keys()][index] ?? null,
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: key => { values.delete(key); },
    clear: () => { values.clear(); },
  };
}

describe('独立课程自测状态', () => {
  it('空白不能提交或自评，非空提交后才可自评；修改即失效', () => {
    let state = emptyLearningState();
    state = updateLearningState(state, { type: 'draft', lessonId: id, value: ' \n ' });
    state = updateLearningState(state, { type: 'submit', lessonId: id });
    state = updateLearningState(state, { type: 'rate', lessonId: id, rating: 'understood' });
    expect(getLessonProgress(state, id).rating).toBeNull();
    expect(hasSubmittedAnswer(getLessonProgress(state, id))).toBe(false);
    state = updateLearningState(state, { type: 'draft', lessonId: id, value: '我的回答' });
    state = updateLearningState(state, { type: 'submit', lessonId: id });
    state = updateLearningState(state, { type: 'rate', lessonId: id, rating: 'understood' });
    expect(getLessonProgress(state, id).rating).toBe('understood');
    state = updateLearningState(state, { type: 'draft', lessonId: id, value: '修改后的回答' });
    expect(getLessonProgress(state, id).rating).toBeNull();
    expect(hasSubmittedAnswer(getLessonProgress(state, id))).toBe(false);
    state = updateLearningState(state, { type: 'rate', lessonId: id, rating: 'understood' });
    expect(getLessonProgress(state, id).rating).toBeNull();
    state = updateLearningState(state, { type: 'submit', lessonId: id });
    expect(getLessonProgress(state, id).submittedAnswer).toBe('修改后的回答');
    expect(getLessonProgress(state, id).rating).toBeNull();
  });

  it('跨课操作不串写，重复提交同一回答不误清已有自评', () => {
    let state = updateLearningState(emptyLearningState(), { type: 'draft', lessonId: id, value: '第一课' });
    state = updateLearningState(state, { type: 'submit', lessonId: id });
    state = updateLearningState(state, { type: 'rate', lessonId: id, rating: 'again' });
    state = updateLearningState(state, { type: 'submit', lessonId: id });
    state = updateLearningState(state, { type: 'select', lessonId: other });
    state = updateLearningState(state, { type: 'draft', lessonId: other, value: '第二课' });
    expect(state.lastLessonId).toBe(other);
    expect(getLessonProgress(state, id)).toEqual({ draft: '第一课', submittedAnswer: '第一课', rating: 'again' });
    expect(getLessonProgress(state, other)).toEqual({ draft: '第二课', submittedAnswer: null, rating: null });
  });

  it('只接纳合法课程ID、有限长度与合法枚举，不信任原型键或外部自评', () => {
    const input = JSON.parse('{"version":1,"lastLessonId":"unknown","lessons":{"__proto__":{"draft":"x","submittedAnswer":"x","rating":"understood"},"unknown":{}}}');
    expect(parseLearningState(input)).toEqual(emptyLearningState());
    expect(updateLearningState(emptyLearningState(), { type: 'select', lessonId: '__proto__' })).toEqual(emptyLearningState());
    expect(updateLearningState(emptyLearningState(), { type: 'draft', lessonId: id, value: 'x'.repeat(ANSWER_MAX_LENGTH + 1) })).toEqual(emptyLearningState());
    expect(parseLearningState({ version: 1, lastLessonId: id, lessons: { [id]: { draft: 'x', submittedAnswer: 'x', rating: 'correct' } } })).toBeNull();
    expect(parseLearningState({ version: 1, lastLessonId: id, lessons: { [id]: { draft: 'x'.repeat(ANSWER_MAX_LENGTH + 1), submittedAnswer: null, rating: null } } })).toBeNull();
    expect(parseLearningState({ version: 1, lastLessonId: id, lessons: { [id]: { draft: '新回答', submittedAnswer: '旧回答', rating: 'understood' } } })?.lessons[id].rating).toBeNull();
  });

  it('读写真实JSON恢复草稿、提交、自评和课程，不接触其他存储键', () => {
    const local = storage();
    local.setItem('mathviz.snapshot.v1', 'old snapshot');
    local.setItem('mathviz.space.v1', 'old space');
    let state = updateLearningState(emptyLearningState(), { type: 'select', lessonId: id });
    state = updateLearningState(state, { type: 'draft', lessonId: id, value: '恢复的回答' });
    state = updateLearningState(state, { type: 'submit', lessonId: id });
    state = updateLearningState(state, { type: 'rate', lessonId: id, rating: 'uncertain' });
    expect(writeLearningState(local, state).ok).toBe(true);
    expect(readLearningState(local)).toEqual({ ok: true, state });
    expect(local.getItem('mathviz.snapshot.v1')).toBe('old snapshot');
    expect(local.getItem('mathviz.space.v1')).toBe('old space');
  });

  it('坏JSON、未知版本、超长输入和读取失败均显式失败且不覆盖原记录', () => {
    const local = storage();
    for (const text of ['{bad', '{"version":99,"lessons":{}}', 'x'.repeat(1_000_001)]) {
      local.setItem(LEARNING_STORAGE_KEY, text);
      expect(readLearningState(local).ok).toBe(false);
      expect(local.getItem(LEARNING_STORAGE_KEY)).toBe(text);
    }
    expect(readLearningState({ getItem: () => { throw new Error('禁止读取'); } }).ok).toBe(false);
  });

  it('写入和移除失败不假报成功，保留原记录且成功后只移除独立键', () => {
    const local = storage();
    local.setItem(LEARNING_STORAGE_KEY, '原记录');
    const failing = { ...local, setItem: vi.fn(() => { throw new Error('写失败'); }), removeItem: vi.fn(() => { throw new Error('删失败'); }) };
    expect(writeLearningState(failing, emptyLearningState()).ok).toBe(false);
    expect(removeLearningState(failing).ok).toBe(false);
    expect(local.getItem(LEARNING_STORAGE_KEY)).toBe('原记录');
    local.setItem('mathviz.snapshot.v1', '原快照');
    expect(removeLearningState(local).ok).toBe(true);
    expect(local.getItem(LEARNING_STORAGE_KEY)).toBeNull();
    expect(local.getItem('mathviz.snapshot.v1')).toBe('原快照');
  });
});
