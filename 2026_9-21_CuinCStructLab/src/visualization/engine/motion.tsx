import { createContext, useContext, useLayoutEffect, useState, useSyncExternalStore } from 'react';

export const MotionContext = createContext({ durationMs: 0, revision: 0 });

export interface MotionItem<T> {
  id: string;
  data: T;
  x: number;
  y: number;
  opacity?: number;
  enterFrom?: { x: number; y: number };
  exitTo?: { x: number; y: number };
}

export interface AnimatedMotionItem<T> {
  id: string;
  data: T;
  x: number;
  y: number;
  opacity: number;
  phase: 'enter' | 'present' | 'exit';
}

interface MotionPlan<T> {
  from: AnimatedMotionItem<T>;
  to: AnimatedMotionItem<T>;
}

function settled<T>(item: MotionItem<T>): AnimatedMotionItem<T> {
  return { id: item.id, data: item.data, x: item.x, y: item.y, opacity: item.opacity ?? 1, phase: 'present' };
}

function geometryKey<T>(items: readonly MotionItem<T>[]): string {
  return JSON.stringify(items.map(({ id, x, y, opacity, enterFrom, exitTo }) => [id, x, y, opacity ?? 1, enterFrom, exitTo]));
}

/** 只对显示坐标补间；算法快照、代码行和变量仍由播放器确定。 */
class MotionStore<T> {
  private frame: AnimatedMotionItem<T>[];
  private targets: readonly MotionItem<T>[];
  private geometry: string;
  private revision: number;
  private instant: boolean;
  private request: number | null = null;
  private listeners = new Set<() => void>();
  private destinations = new Map<string, AnimatedMotionItem<T>>();

  constructor(items: readonly MotionItem<T>[], revision: number, instant: boolean) {
    this.frame = items.map(settled);
    this.targets = items;
    this.geometry = geometryKey(items);
    this.revision = revision;
    this.instant = instant;
  }

  snapshot = (): AnimatedMotionItem<T>[] => this.frame;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  cancel = (): void => {
    if (this.request !== null) cancelAnimationFrame(this.request);
    this.request = null;
  };

  private publish(frame: AnimatedMotionItem<T>[]): void {
    this.frame = frame;
    for (const listener of this.listeners) listener();
  }

  update(items: readonly MotionItem<T>[], durationMs: number, revision: number, reduced: boolean): void {
    const geometry = geometryKey(items);
    const instant = durationMs <= 0 || reduced;
    const previousTargets = new Map(this.targets.map((item) => [item.id, item]));
    this.targets = items;
    if (geometry === this.geometry && revision === this.revision && instant === this.instant) return;
    this.cancel();
    const reset = revision !== this.revision || instant;
    this.geometry = geometry;
    this.revision = revision;
    this.instant = instant;
    if (reset) {
      this.destinations.clear();
      this.publish(items.map(settled));
      return;
    }

    const visible = new Map(this.frame.map((item) => [item.id, item]));
    const plans: MotionPlan<T>[] = items.map((item) => {
      const current = visible.get(item.id);
      const to = settled(item);
      const phase: AnimatedMotionItem<T>['phase'] = current ? 'present' : 'enter';
      const from = current
        ? { ...current, data: item.data, phase }
        : { ...to, x: item.enterFrom?.x ?? item.x, y: item.enterFrom?.y ?? item.y - 28, opacity: 0, phase };
      return { from, to };
    });
    const nextIds = new Set(items.map((item) => item.id));
    for (const current of this.frame) {
      if (nextIds.has(current.id)) continue;
      const exit = previousTargets.get(current.id)?.exitTo;
      const previousDestination = this.destinations.get(current.id);
      const to: AnimatedMotionItem<T> = {
        ...current,
        x: exit?.x ?? previousDestination?.x ?? current.x,
        y: exit?.y ?? previousDestination?.y ?? current.y - 28,
        opacity: 0,
        phase: 'exit',
      };
      plans.push({ from: { ...current, phase: 'exit' }, to });
    }
    this.destinations = new Map(plans.map(({ to }) => [to.id, to]));
    if (plans.every(({ from, to }) => from.x === to.x && from.y === to.y && from.opacity === to.opacity)) {
      this.publish(items.map(settled));
      return;
    }
    this.publish(plans.map(({ from }) => from));
    const started = performance.now();
    const tick = (now: number): void => {
      const progress = Math.min(1, Math.max(0, (now - started) / durationMs));
      // 五次平滑曲线使起止速度与加速度均连续，避免抵达时生硬刹停。
      const eased = progress * progress * progress * (progress * (progress * 6 - 15) + 10);
      if (progress === 1) {
        this.request = null;
        this.publish(items.map(settled));
        return;
      }
      this.publish(plans.map(({ from, to }) => ({
        ...from,
        x: from.x + (to.x - from.x) * eased,
        y: from.y + (to.y - from.y) * eased,
        opacity: from.opacity + (to.opacity - from.opacity) * eased,
      })));
      this.request = requestAnimationFrame(tick);
    };
    this.request = requestAnimationFrame(tick);
  }
}

function subscribeReducedMotion(listener: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const query = window.matchMedia('(prefers-reduced-motion: reduce)');
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}

function reducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** 同一元素始终沿当前屏幕位置续接，快速回退也不会先跳回上一帧起点。 */
export function useMotionItems<T>(items: readonly MotionItem<T>[]): AnimatedMotionItem<T>[] {
  const { durationMs, revision } = useContext(MotionContext);
  const reduced = useSyncExternalStore(subscribeReducedMotion, reducedMotion, () => false);
  const [store] = useState(() => new MotionStore(items, revision, durationMs <= 0 || reduced));
  const frame = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  useLayoutEffect(() => {
    store.update(items, durationMs, revision, reduced);
  }, [store, items, durationMs, revision, reduced]);
  useLayoutEffect(() => store.cancel, [store]);
  const data = new Map(items.map((item) => [item.id, item.data]));
  return frame.map((item) => ({ ...item, data: data.get(item.id) ?? item.data }));
}

/** 操作内保留已用画布范围，扩展时补间，避免退出节点带动整图突然缩放。 */
export function useMotionBounds(width: number, height: number): { width: number; height: number } {
  const { durationMs, revision } = useContext(MotionContext);
  const [extent, setExtent] = useState({ width, height, revision });
  const reset = extent.revision !== revision || durationMs <= 0;
  const next = {
    width: reset ? width : Math.max(extent.width, width),
    height: reset ? height : Math.max(extent.height, height),
    revision,
  };
  if (next.width !== extent.width || next.height !== extent.height || next.revision !== extent.revision) setExtent(next);
  const [frame] = useMotionItems([{ id: 'canvas-bounds', data: null, x: next.width, y: next.height }]);
  return { width: frame!.x, height: frame!.y };
}
