import { act, cleanup, render, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sortWithSteps } from '../../core/algorithms/sorting';
import { seqListFrom, seqListInsert } from '../../core/data-structures/seqlist';
import { circularQueueFrom, cqDequeue, cqEnqueue, linkedQueueFrom, lqDequeue, lqEnqueue } from '../../core/data-structures/queue';
import { arrayStackFrom, arrayStackPop, arrayStackPush } from '../../core/data-structures/stack';
import type { QueueState, StackState, Step, VisualState } from '../../core/types';
import { MotionContext, useMotionBounds, useMotionItems, type MotionItem } from '../engine/motion';
import { StateRenderer } from './StateRenderer';

type LinearState = QueueState | StackState;
interface Position { x: number; y: number }

// 只控制平台时间；被测组件、操作步骤和动画计算全部使用生产实现。
let time = 0;
let frameId = 0;
let frames = new Map<number, FrameRequestCallback>();
let reducedMotion = false;
let mediaListeners = new Set<() => void>();

beforeEach(() => {
  time = 0;
  frameId = 0;
  frames = new Map();
  reducedMotion = false;
  mediaListeners = new Set();
  vi.spyOn(performance, 'now').mockImplementation(() => time);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback): number => {
    const id = ++frameId;
    frames.set(id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number): void => { frames.delete(id); });
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() { return reducedMotion && query.includes('prefers-reduced-motion'); },
    media: query,
    onchange: null,
    addEventListener: (_event: string, listener: () => void) => { mediaListeners.add(listener); },
    removeEventListener: (_event: string, listener: () => void) => { mediaListeners.delete(listener); },
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => true,
  }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function advance(milliseconds: number): void {
  const target = time + milliseconds;
  while (time < target) {
    time = Math.min(time + 16, target);
    const callbacks = [...frames.values()];
    frames.clear();
    act(() => { for (const callback of callbacks) callback(time); });
  }
}

function canvas<S extends VisualState>(state: S, step: Step<S> | null, durationMs = 600, revision = 1, variant: 'auto' | 'bars' = 'auto'): React.ReactElement {
  return <MotionContext.Provider value={{ durationMs, revision }}>
    <StateRenderer state={state} highlight={step?.highlight ?? []} step={step as Step | null} variant={variant} />
  </MotionContext.Provider>;
}

function token(container: HTMLElement, id: string): HTMLElement {
  const element = container.querySelector<HTMLElement>(`[data-motion-id="${id}"]`);
  expect(element, `可见动画元素 ${id} 必须存在`).not.toBeNull();
  return element!;
}

function position(element: HTMLElement): Position {
  const transform = element.style.transform || element.getAttribute('transform') || '';
  const translate = /translate(?:3d)?\(\s*(-?[\d.]+)(?:px)?(?:\s*,\s*|\s+)(-?[\d.]+)(?:px)?/.exec(transform);
  if (translate) return { x: Number(translate[1]), y: Number(translate[2]) };
  const translateX = /translateX\(\s*(-?[\d.]+)(?:px)?\s*\)/.exec(transform);
  if (translateX) return { x: Number(translateX[1]), y: 0 };
  const matrix = /^matrix\(([^)]+)\)$/.exec(transform);
  if (matrix) {
    const values = matrix[1]!.split(',').map(Number);
    return { x: values[4]!, y: values[5]! };
  }
  throw new Error(`动画元素未输出可采样的位置 transform：${transform}`);
}

function opacity(element: HTMLElement): number {
  return element.style.opacity === '' ? 1 : Number(element.style.opacity);
}

function distance(from: Position, to: Position): number {
  return Math.hypot(to.x - from.x, to.y - from.y);
}

function expectSamePosition(actual: Position, expected: Position): void {
  expect(actual.x).toBeCloseTo(expected.x, 6);
  expect(actual.y).toBeCloseTo(expected.y, 6);
}

function deletion<S extends LinearState>(steps: Step<S>[], id: string): Step<S> {
  const contains = (state: LinearState): boolean => state.kind === 'stack'
    ? state.frames.some((frame) => frame.id === id)
    : state.slots.some((slot) => slot?.id === id);
  const step = steps.find((item) => contains(item.beforeState) && !contains(item.afterState));
  expect(step, '夹具必须使用生产操作生成的真实移除步骤').toBeDefined();
  return step!;
}

function insertion<S extends LinearState>(steps: Step<S>[], id: string): Step<S> {
  const contains = (state: LinearState): boolean => state.kind === 'stack'
    ? state.frames.some((frame) => frame.id === id)
    : state.slots.some((slot) => slot?.id === id);
  const step = steps.find((item) => !contains(item.beforeState) && contains(item.afterState));
  expect(step, '夹具必须使用生产操作生成的真实加入步骤').toBeDefined();
  return step!;
}

function motionProvider({ children }: { children: ReactNode }): React.ReactElement {
  return <MotionContext.Provider value={{ durationMs: 600, revision: 1 }}>{children}</MotionContext.Provider>;
}

describe('生产动画时钟的公共行为', () => {
  it('坐标从当前值经过中间态抵达新目标，初次挂载不从虚构起点飞入', () => {
    const first: MotionItem<string>[] = [{ id: 'a', data: '原值', x: 10, y: 20 }];
    const next: MotionItem<string>[] = [{ id: 'a', data: '新值', x: 110, y: 220 }];
    const { result, rerender } = renderHook(({ items }) => useMotionItems(items), {
      initialProps: { items: first }, wrapper: motionProvider,
    });
    expect(result.current[0]).toMatchObject({ x: 10, y: 20, opacity: 1, phase: 'present' });

    rerender({ items: next });

    expect(result.current[0]).toMatchObject({ x: 10, y: 20, data: '新值' });
    advance(300);
    expect(result.current[0]!.x).toBeGreaterThan(10);
    expect(result.current[0]!.x).toBeLessThan(110);
    expect(result.current[0]!.y).toBeGreaterThan(20);
    expect(result.current[0]!.y).toBeLessThan(220);
    advance(400);
    expect(result.current[0]).toMatchObject({ x: 110, y: 220, opacity: 1, phase: 'present' });
  });

  it('快速重定向保留当前显示坐标，相同目标的重渲染不重启动画', () => {
    const first: MotionItem<string>[] = [{ id: 'a', data: '原值', x: 10, y: 20 }];
    const { result, rerender } = renderHook(({ items }) => useMotionItems(items), {
      initialProps: { items: first }, wrapper: motionProvider,
    });
    rerender({ items: [{ id: 'a', data: '新值', x: 110, y: 220 }] });
    advance(180);
    const before = result.current[0]!;

    rerender({ items: [{ id: 'a', data: '回退', x: 10, y: 20 }] });

    expectSamePosition(result.current[0]!, before);
    advance(300);
    const middle = result.current[0]!;
    expect(distance(middle, { x: 10, y: 20 })).toBeLessThan(distance(before, { x: 10, y: 20 }));
    rerender({ items: [{ id: 'a', data: '说明文字改变', x: 10, y: 20 }] });
    expectSamePosition(result.current[0]!, middle);
    expect(result.current[0]!.data).toBe('说明文字改变');
    advance(350);
    expect(result.current[0]).toMatchObject({ x: 10, y: 20, phase: 'present' });
  });

  it('画布扩展经过中间尺寸，操作内不收缩，换操作和零时长准确重置', () => {
    let revision = 1;
    let durationMs = 600;
    const { result, rerender } = renderHook(({ width, height }) => useMotionBounds(width, height), {
      initialProps: { width: 300, height: 200 },
      wrapper: ({ children }) => <MotionContext.Provider value={{ durationMs, revision }}>{children}</MotionContext.Provider>,
    });
    expect(result.current).toEqual({ width: 300, height: 200 });

    rerender({ width: 600, height: 400 });

    expect(result.current).toEqual({ width: 300, height: 200 });
    advance(300);
    expect(result.current.width).toBeGreaterThan(300);
    expect(result.current.width).toBeLessThan(600);
    expect(result.current.height).toBeGreaterThan(200);
    expect(result.current.height).toBeLessThan(400);
    advance(400);
    expect(result.current).toEqual({ width: 600, height: 400 });
    rerender({ width: 200, height: 100 });
    advance(700);
    expect(result.current).toEqual({ width: 600, height: 400 });

    revision = 2;
    rerender({ width: 200, height: 100 });
    expect(result.current).toEqual({ width: 200, height: 100 });
    durationMs = 0;
    rerender({ width: 150, height: 80 });
    expect(result.current).toEqual({ width: 150, height: 80 });
    expect(frames.size).toBe(0);
  });

  it('卸载真正取消未执行的动画帧及偏好订阅', () => {
    const first: MotionItem<string>[] = [{ id: 'a', data: '原值', x: 10, y: 20 }];
    const { rerender, unmount } = renderHook(({ items }) => useMotionItems(items), {
      initialProps: { items: first }, wrapper: motionProvider,
    });
    rerender({ items: [{ id: 'a', data: '新值', x: 110, y: 220 }] });
    advance(100);
    expect(frames.size).toBeGreaterThan(0);
    expect(mediaListeners.size).toBeGreaterThan(0);

    unmount();

    expect(frames.size).toBe(0);
    expect(mediaListeners.size).toBe(0);
    advance(1000);
    expect(frames.size).toBe(0);
  });
});

describe('真实渲染器的动画连续性', () => {
  it('真实 pop 后保留原栈顶，出场中间态可见，完成后才移除', () => {
    const initial = arrayStackFrom([10, 20]).steps.at(-1)!.afterState;
    const id = initial.frames.at(-1)!.id;
    const step = deletion(arrayStackPop(initial).steps, id);
    const { container, rerender } = render(canvas(step.beforeState, null));
    expect(token(container, id)).toHaveTextContent('20');
    const before = position(token(container, id));

    rerender(canvas(step.afterState, step));

    expect(token(container, id)).toHaveTextContent('20');
    expect(token(container, id)).toHaveAttribute('data-motion-phase', 'exit');
    expectSamePosition(position(token(container, id)), before);
    advance(300);
    const middle = token(container, id);
    expect(opacity(middle)).toBeGreaterThan(0);
    expect(opacity(middle)).toBeLessThan(1);
    expect(distance(position(middle), before)).toBeGreaterThan(1);
    advance(400);
    expect(container.querySelector(`[data-motion-id="${id}"]`)).toBeNull();
    expect(container).toHaveTextContent('10');
  });

  it('真实循环队列出队保留原值，而非立即用空槽覆盖出场画面', () => {
    const initial = circularQueueFrom([11, 22]).steps.at(-1)!.afterState;
    const id = initial.slots[initial.front]!.id;
    const step = deletion(cqDequeue(initial).steps, id);
    const { container, rerender } = render(canvas(step.beforeState, null));
    const before = position(token(container, id));

    rerender(canvas(step.afterState, step));

    expect(token(container, id)).toHaveTextContent('11');
    expectSamePosition(position(token(container, id)), before);
    advance(200);
    expect(opacity(token(container, id))).toBeGreaterThan(0);
    expect(opacity(token(container, id))).toBeLessThan(1);
    advance(500);
    expect(container.querySelector(`[data-motion-id="${id}"]`)).toBeNull();
    expect(container).toHaveTextContent('22');
  });

  it('真实链队列 free 后队头连续退出，后继节点连续补位', () => {
    const initial = linkedQueueFrom([11, 22, 33, 44, 55]).steps.at(-1)!.afterState;
    const id = initial.nodes[0]!.id;
    const successor = initial.nodes[1]!.id;
    const removal = lqDequeue(initial).steps.find((step) => step.type === 'free');
    expect(removal).toBeDefined();
    const step = removal!;
    const { container, rerender } = render(canvas(step.beforeState, null));
    expect(container.querySelector(`[data-id="${id}"]`)).toHaveTextContent('11');
    const before = position(token(container, successor));
    const scene = container.querySelector<HTMLElement>('.pointer-scene')!;
    const beforeWidth = scene.style.width;

    rerender(canvas(step.afterState, step));

    expect(container.querySelector(`[data-id="${id}"]`), '真实链队列走 ListView，逻辑 free 后仍需播放原队头的出场轨迹').toHaveTextContent('11');
    expect(token(container, id)).toHaveAttribute('data-motion-phase', 'exit');
    expectSamePosition(position(token(container, successor)), before);
    advance(300);
    const middle = position(token(container, successor));
    expect(opacity(token(container, id))).toBeGreaterThan(0);
    expect(opacity(token(container, id))).toBeLessThan(1);
    advance(400);
    const final = position(token(container, successor));
    expect(final.x).toBeLessThan(middle.x);
    expect(middle.x).toBeLessThan(before.x);
    expect(container.querySelector(`[data-motion-id="${id}"]`)).toBeNull();
    expect(container.querySelector(`[data-id="${successor}"]`)).toHaveTextContent('22');
    expect(scene.style.width, '退出完成不能突然缩放整幅链表').toBe(beforeWidth);
  });

  it('真实链队列候选节点接入队尾时复用同一画布节点，连线跟随移动', () => {
    const initial = linkedQueueFrom([11, 22]).steps.at(-1)!.afterState;
    const outcome = lqEnqueue(initial, 33);
    const id = outcome.steps.at(-1)!.afterState.nodes.at(-1)!.id;
    const attach = outcome.steps.find((step) => step.beforeState.nodes.find((node) => node.id === id)?.floating
      && !step.afterState.nodes.find((node) => node.id === id)?.floating);
    expect(attach).toBeDefined();
    const step = attach!;
    const { container, rerender } = render(canvas(step.beforeState, null));
    const node = token(container, id);
    const parent = node.parentNode;
    const before = position(node);
    const scene = container.querySelector<HTMLElement>('.pointer-scene')!;
    const beforeHeight = scene.style.height;

    rerender(canvas(step.afterState, step));

    expect(token(container, id)).toBe(node);
    expect(node.parentNode).toBe(parent);
    expectSamePosition(position(node), before);
    const wire = container.querySelector(`[data-to="${id}"][data-change="added"]`);
    expect(wire).not.toBeNull();
    const initialPath = wire!.getAttribute('d');
    advance(300);
    const middle = position(node);
    const middlePath = wire!.getAttribute('d');
    advance(400);
    const final = position(node);
    expect(final.y).toBeLessThan(middle.y);
    expect(middle.y).toBeLessThan(before.y);
    expect(middlePath).not.toBe(initialPath);
    expect(wire!.getAttribute('d')).not.toBe(middlePath);
    expect(token(container, id)).toBe(node);
    expect(node.parentNode).toBe(parent);
    expect(scene.style.height, '候选节点归位不能突然收起下方画布').toBe(beforeHeight);
  });

  it.each(['front', 'rear'] as const)('循环队列 %s 从末格回绕首格时经过槽位外侧的连续轨迹', (pointer) => {
    let state = circularQueueFrom([11, 22, 33, 44, 55]).steps.at(-1)!.afterState;
    state = cqDequeue(state).steps.at(-1)!.afterState;
    state = cqDequeue(state).steps.at(-1)!.afterState;
    const enqueue = cqEnqueue(state, 66);
    let steps = enqueue.steps;
    if (pointer === 'front') {
      state = enqueue.steps.at(-1)!.afterState;
      for (let index = 0; index < 3; index++) state = cqDequeue(state).steps.at(-1)!.afterState;
      steps = cqDequeue(state).steps;
    }
    const wrap = steps.find((step) => step.type === 'wraparound');
    expect(wrap, '夹具必须生成真实的末格回绕步骤').toBeDefined();
    const step = wrap!;
    const { container, rerender } = render(canvas(step.beforeState, null));
    const before = position(token(container, pointer));

    rerender(canvas(step.afterState, step));

    expectSamePosition(position(token(container, pointer)), before);
    advance(300);
    const middle = position(token(container, pointer));
    advance(400);
    const final = position(token(container, pointer));
    expect(distance(before, final)).toBeGreaterThan(1);
    expect(distance(middle, before)).toBeGreaterThan(1);
    expect(distance(middle, final)).toBeGreaterThan(1);
    if (pointer === 'rear') expect(middle.y).toBeGreaterThan(Math.max(before.y, final.y) + 1);
    else expect(middle.y).toBeLessThan(Math.min(before.y, final.y) - 1);
  });

  it('快速出入队复用同一循环槽时，旧值继续退出，新值独立进入', () => {
    const initial = circularQueueFrom([11], 2).steps.at(-1)!.afterState;
    const { container, rerender } = render(canvas(initial, null));
    const apply = (steps: Step<QueueState>[]): QueueState => {
      for (const step of steps) {
        rerender(canvas(step.afterState, step));
        advance(16);
      }
      return steps.at(-1)!.afterState;
    };
    let state = apply(cqDequeue(initial).steps);
    state = apply(cqEnqueue(state, 22).steps);
    state = apply(cqDequeue(state).steps);
    apply(cqEnqueue(state, 33).steps);

    const reused = [...container.querySelectorAll<HTMLElement>('[data-motion-id="q0"]')];
    expect(reused.map((element) => element.textContent).sort()).toEqual(['11', '33']);
    expect(reused.find((element) => element.textContent === '11')).toHaveAttribute('data-motion-phase', 'exit');
    expect(reused.find((element) => element.textContent === '33')).not.toHaveAttribute('data-motion-phase', 'exit');
    advance(700);
    expect([...container.querySelectorAll('[data-motion-id="q0"]')].map((element) => element.textContent)).toEqual(['33']);
  });

  it('真实入队元素经过多个不同的中间位置再抵达目标格', () => {
    const initial = circularQueueFrom([11]).steps.at(-1)!.afterState;
    const outcome = cqEnqueue(initial, 22);
    const id = outcome.steps.at(-1)!.afterState.slots[initial.rear]!.id;
    const step = insertion(outcome.steps, id);
    const { container, rerender } = render(canvas(step.beforeState, null));

    rerender(canvas(step.afterState, step));
    expect(token(container, id)).toHaveTextContent('22');
    const samples = [position(token(container, id))];
    for (let index = 0; index < 3; index++) {
      advance(150);
      samples.push(position(token(container, id)));
    }
    advance(250);
    const final = position(token(container, id));

    expect(new Set(samples.map((point) => `${point.x.toFixed(3)},${point.y.toFixed(3)}`)).size).toBeGreaterThanOrEqual(3);
    expect(distance(samples[0]!, final)).toBeGreaterThan(1);
    for (let index = 1; index < samples.length; index++) {
      expect(distance(samples[index]!, final)).toBeLessThan(distance(samples[index - 1]!, final));
    }
    expect(distance(samples.at(-1)!, final)).toBeGreaterThan(0.01);
    expect(token(container, id)).toHaveAttribute('data-motion-phase', 'present');
    expect(opacity(token(container, id))).toBeCloseTo(1);
  });

  it('入栈尚未结束就出栈，从屏幕当前显示位置接续而非跳回端点', () => {
    const initial = arrayStackFrom([10]).steps.at(-1)!.afterState;
    const pushed = arrayStackPush(initial, 20);
    const pushedState = pushed.steps.at(-1)!.afterState;
    const id = pushedState.frames.at(-1)!.id;
    const enter = insertion(pushed.steps, id);
    const leave = deletion(arrayStackPop(pushedState).steps, id);
    const { container, rerender } = render(canvas(enter.beforeState, null));
    rerender(canvas(enter.afterState, enter));
    advance(180);
    const beforeRetarget = position(token(container, id));
    const opacityBeforeRetarget = opacity(token(container, id));

    rerender(canvas(leave.afterState, leave));

    expectSamePosition(position(token(container, id)), beforeRetarget);
    expect(opacity(token(container, id))).toBeCloseTo(opacityBeforeRetarget, 6);
    expect(token(container, id)).toHaveAttribute('data-motion-phase', 'exit');
    advance(100);
    expect(distance(position(token(container, id)), beforeRetarget)).toBeGreaterThan(0.01);
    advance(600);
    expect(container.querySelector(`[data-motion-id="${id}"]`)).toBeNull();
  });

  it('动画中重置为零时长会清掉旧出场元素，旧帧不能复活节点', () => {
    const initial = arrayStackFrom([10, 20]).steps.at(-1)!.afterState;
    const id = initial.frames.at(-1)!.id;
    const step = deletion(arrayStackPop(initial).steps, id);
    const { container, rerender } = render(canvas(step.beforeState, null));
    rerender(canvas(step.afterState, step));
    advance(120);
    expect(token(container, id)).toHaveTextContent('20');

    rerender(canvas(step.afterState, step, 0));

    expect(container.querySelector(`[data-motion-id="${id}"]`)).toBeNull();
    advance(1200);
    expect(container.querySelector(`[data-motion-id="${id}"]`)).toBeNull();
    expect(container).toHaveTextContent('10');
  });

  it('切换演示 revision 即使复用元素 id 也不继承旧出场状态', () => {
    const initial = arrayStackFrom([10, 20]).steps.at(-1)!.afterState;
    const id = initial.frames.at(-1)!.id;
    const step = deletion(arrayStackPop(initial).steps, id);
    const replacement = arrayStackFrom([40, 50]).steps.at(-1)!.afterState;
    const { container, rerender } = render(canvas(step.beforeState, null));
    rerender(canvas(step.afterState, step));
    advance(120);
    expect(token(container, id)).toHaveAttribute('data-motion-phase', 'exit');

    rerender(canvas(replacement, null, 600, 2));

    expect(token(container, id)).toHaveTextContent('50');
    expect(token(container, id)).toHaveAttribute('data-motion-phase', 'present');
    const resetPosition = position(token(container, id));
    advance(1200);
    expect(token(container, id)).toHaveTextContent('50');
    expectSamePosition(position(token(container, id)), resetPosition);
  });

  it('动画过程中开启减弱动态也会立即清除出场元素', () => {
    const initial = arrayStackFrom([10, 20]).steps.at(-1)!.afterState;
    const id = initial.frames.at(-1)!.id;
    const step = deletion(arrayStackPop(initial).steps, id);
    const { container, rerender } = render(canvas(step.beforeState, null));
    rerender(canvas(step.afterState, step));
    advance(120);
    expect(token(container, id)).toHaveTextContent('20');

    act(() => {
      reducedMotion = true;
      for (const listener of mediaListeners) listener();
    });

    expect(container.querySelector(`[data-motion-id="${id}"]`)).toBeNull();
    advance(1200);
    expect(container.querySelector(`[data-motion-id="${id}"]`)).toBeNull();
  });

  it('减弱动态时真实出栈立即呈现正确终态，不遗留透明幽灵节点', () => {
    reducedMotion = true;
    const initial = arrayStackFrom([10, 20]).steps.at(-1)!.afterState;
    const id = initial.frames.at(-1)!.id;
    const step = deletion(arrayStackPop(initial).steps, id);
    const { container, rerender } = render(canvas(step.beforeState, null));

    rerender(canvas(step.afterState, step));

    expect(container.querySelector(`[data-motion-id="${id}"]`)).toBeNull();
    expect(container).toHaveTextContent('10');
    advance(1200);
    expect(container.querySelector(`[data-motion-id="${id}"]`)).toBeNull();
  });
});

describe('排序与顺序表的真实搬移步骤', () => {
  it.each(['auto', 'bars'] as const)('%s 视图的重复值独立换位，回退沿当前轨迹返回', (variant) => {
    const swap = sortWithSteps('bubble', [2, 1, 2]).steps.find((step) => step.type === 'swap');
    expect(swap).toBeDefined();
    const step = swap!;
    const { container, rerender } = render(canvas(step.beforeState, null, 600, 1, variant));
    const copies = [...container.querySelectorAll<HTMLElement>('[data-motion-id]')].filter((element) => element.textContent === '2');
    expect(copies).toHaveLength(2);
    const moving = copies[0]!;
    const fixed = copies[1]!;
    const movingId = moving.dataset.motionId!;
    const fixedId = fixed.dataset.motionId!;
    expect(movingId).not.toBe(fixedId);
    const before = position(moving);
    const fixedPosition = position(fixed);

    rerender(canvas(step.afterState, step, 600, 1, variant));

    expect(token(container, movingId)).toBe(moving);
    expect(token(container, fixedId)).toBe(fixed);
    expectSamePosition(position(moving), before);
    advance(300);
    const middle = position(moving);
    expectSamePosition(position(fixed), fixedPosition);
    expect(moving).toHaveTextContent('2');
    advance(400);
    const final = position(moving);
    expect(final.x).toBeGreaterThan(middle.x);
    expect(middle.x).toBeGreaterThan(before.x);
    expectSamePosition(position(fixed), fixedPosition);
    expect(container.querySelectorAll('[data-motion-id]')).toHaveLength(3);

    rerender(canvas(step.beforeState, null, 600, 1, variant));

    expectSamePosition(position(moving), final);
    advance(300);
    const returning = position(moving);
    expect(returning.x).toBeLessThan(final.x);
    expect(returning.x).toBeGreaterThan(before.x);
    advance(400);
    expectSamePosition(position(moving), before);
    expectSamePosition(position(fixed), fixedPosition);
  });

  it.each(['copy', 'relocate'] as const)('顺序表 %s 复制保留源值，经过中间位置后才更新目标格', (kind) => {
    const initial = seqListFrom([10, 20], kind === 'copy' ? 4 : 2).steps.at(-1)!.afterState;
    const steps = seqListInsert(initial, 0, 5).steps;
    const index = steps.findIndex((step) => step.arrayChange?.kind === kind);
    expect(index).toBeGreaterThanOrEqual(0);
    const step = steps[index]!;
    const { from, to, value } = step.arrayChange!;
    const { container, rerender } = render(canvas(step.beforeState, null));
    const sourceId = step.beforeState.cells[from!]!.id;
    const targetId = `${kind === 'relocate' ? 'new-' : ''}${step.afterState.cells[to!]!.id}`;
    const source = container.querySelector(`[data-id="${sourceId}"] > span`)!;
    const target = (): Element | null => container.querySelector(`[data-id="${targetId}"] > span`);
    const oldValue = target()!.textContent;
    expect(source).toHaveTextContent(String(value));

    rerender(canvas(step.afterState, step));

    const id = `copy-${step.id}`;
    const before = position(token(container, id));
    expect(target()!.textContent).toBe(oldValue);
    advance(300);
    const middle = position(token(container, id));
    expect(distance(before, middle)).toBeGreaterThan(1);
    expect(target()!.textContent).toBe(oldValue);
    expect(source).toHaveTextContent(String(value));
    advance(400);
    expect(container.querySelector(`[data-motion-id="${id}"]`)).toBeNull();
    expect(target()).toHaveTextContent(String(value));
    expect(source).toHaveTextContent(String(value));

    const next = steps[index + 1]!;
    rerender(canvas(next.afterState, next));
    expect(container.querySelector(`[data-motion-id="${id}"]`), '完成的复制值不能在下一步作为退出元素重新闪现').toBeNull();
    advance(700);
    expect(container.querySelector(`[data-motion-id="${id}"]`)).toBeNull();
  });
});
