import { describe, expect, it } from 'vitest';
import { LEARNING_LESSONS } from '@/content/calculus-curriculum';
import { createLabStore, MAX_EXPRESSIONS } from '@/stores/lab-store';
import { startLearningLesson } from './start-lesson';

const lesson = (id: string) => LEARNING_LESSONS.find(item => item.id === id)!;

describe('课程启动', () => {
  it('使用隐藏空白行，并恢复合适视口与实验设置', () => {
    const store = createLabStore();
    store.getState().toggle('expression-1');
    store.getState().limitTo({ enabled: true, c: 5, h: 0.5 });
    const result = startLearningLesson(store, lesson('limit-sinc'));
    expect(result).toEqual({ ok: true, expressionId: 'expression-1' });
    expect(store.getState().expressions).toHaveLength(1);
    expect(store.getState().expressions[0]).toMatchObject({ status: 'valid', visible: true });
    expect(store.getState().limit).toMatchObject({ enabled: true, c: 0, h: 0.01 });
    expect(store.getState().viewport).toEqual(lesson('limit-sinc').viewport);
  });

  it('保留已编辑公式和非法草稿，相同示例反复打开不增加行', () => {
    const store = createLabStore();
    store.getState().draft('expression-1', 'x+');
    store.getState().commit('expression-1', 'x+');
    startLearningLesson(store, lesson('derivative-secant'));
    expect(store.getState().expressions).toHaveLength(2);
    expect(store.getState().expressions[0]).toMatchObject({ rawLatex: 'x+', status: 'invalid' });
    const id = store.getState().activeId;
    store.getState().derivativeTo({ x0: 4, dx: 0.001 });
    store.getState().toggle(id!);
    startLearningLesson(store, lesson('derivative-secant'));
    expect(store.getState().expressions).toHaveLength(2);
    expect(store.getState().activeId).toBe(id);
    expect(store.getState().derivative).toMatchObject({ x0: 1, dx: 1, enabled: true });
    expect(store.getState().expressions[1].visible).toBe(true);
  });

  it('相同公式在不同课程中复用，并使用各自的积分区间', () => {
    const store = createLabStore();
    startLearningLesson(store, lesson('integral-accumulation'));
    const id = store.getState().activeId;
    startLearningLesson(store, lesson('integral-signed-area'));
    expect(store.getState().expressions).toHaveLength(1);
    expect(store.getState().activeId).toBe(id);
    expect(store.getState().integral).toMatchObject({ a: -1, b: 1, n: 8 });
  });

  it('达到行数上限时拒绝新课，允许复用已有演示', () => {
    const store = createLabStore();
    for (let i = 0; i < MAX_EXPRESSIONS; i++) {
      if (i) store.getState().add();
      const id = store.getState().activeId!;
      const latex = i ? 'x' : 'x^2';
      store.getState().draft(id, latex);
      store.getState().commit(id, latex);
    }
    const before = store.getState();
    const result = startLearningLesson(store, lesson('limit-sinc'));
    expect(result.ok).toBe(false);
    expect(store.getState()).toBe(before);
    expect(startLearningLesson(store, lesson('derivative-secant')).ok).toBe(true);
    expect(store.getState().expressions).toHaveLength(MAX_EXPRESSIONS);
  });

  it('先校验新表达式及参数预算，失败时不改变工作区', () => {
    const store = createLabStore();
    const before = store.getState();
    expect(startLearningLesson(store, { ...lesson('limit-sinc'), latex: 'x+' }).ok).toBe(false);
    expect(store.getState()).toBe(before);
    const names = ['a', 'b', 'c', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'm', 'n'];
    store.getState().draft('expression-1', names.join('+') + '+x');
    store.getState().commit('expression-1', names.join('+') + '+x');
    expect(Object.keys(store.getState().parameters)).toHaveLength(12);
    const full = store.getState();
    expect(startLearningLesson(store, { ...lesson('limit-sinc'), latex: 'q x' }).ok).toBe(false);
    expect(store.getState()).toBe(full);
  });

  it('不会重置同名共享参数的学生设置，图像课关闭其他实验', () => {
    const store = createLabStore();
    startLearningLesson(store, lesson('function-parameters'));
    store.getState().parameter('a', 3);
    store.getState().integralTo({ enabled: true });
    startLearningLesson(store, lesson('function-parameters'));
    expect(store.getState().parameters.a.value).toBe(3);
    expect(store.getState().integral.enabled).toBe(false);
    expect(store.getState().derivative.enabled).toBe(false);
    expect(store.getState().geometry.enabled).toBe(false);
  });
});
