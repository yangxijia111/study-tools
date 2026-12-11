/**
 * 播放器 React 绑定：rAF 驱动引擎 + useSyncExternalStore 订阅快照。
 * 新运行（steps 数组引用/identityKey 变化）时重建引擎，从第 0 步开始——
 * 只按 stepCount 记忆化是不够的：两次运行的步数可能相同（如 BFS 只改边权重），
 * 此时旧引擎会残留上一次的 index/playing/finished，新动画从中断处继续。
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { BASE_STEP_MS, PlaybackEngine } from '../../core/player/engine';
import type { PlayerSnapshot } from '../../core/player/engine';

export function usePlayback(
  stepCount: number,
  /** 运行身份：新运行的标识（通常是 steps 数组引用）；步数相同时也触发引擎重建 */
  identityKey: unknown,
): { engine: PlaybackEngine; snapshot: PlayerSnapshot } {
  // identityKey 不出现在回调体内却列在依赖里是故意的：它是「新运行」的重建键
  //（步数相同时也必须换新引擎），eslint 无法从数据流推断出这一点
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const engine = useMemo(() => new PlaybackEngine(stepCount), [stepCount, identityKey]);
  const snapshot = useSyncExternalStore(engine.subscribe, engine.getSnapshot);

  useEffect(() => {
    // jsdom 等测试环境可能没有 rAF：无时钟时引擎仍可通过控制按钮驱动
    if (typeof requestAnimationFrame !== 'function') return;
    let raf: number | null = null;
    let last: number | null = null;
    const visible = () => !document.hidden && document.documentElement.dataset.suiteActive !== 'false';

    function stop() {
      if (raf !== null) cancelAnimationFrame(raf);
      raf = null;
      last = null;
    }

    function schedule() {
      if (!engine.getSnapshot().playing || !visible()) stop();
      else if (raf === null) raf = requestAnimationFrame(loop);
    }

    function visibilityChanged() {
      if (!visible()) engine.pause();
      schedule();
    }

    function loop(now: number) {
      raf = null;
      if (!visible()) { visibilityChanged(); return; }
      const stepMs = BASE_STEP_MS / engine.getSnapshot().speed;
      // 卡顿或恢复窗口时至多推进一步，避免跳过没显示过的说明。
      const elapsed = last === null ? 0 : Math.min(now - last, stepMs);
      last = now;
      engine.tick(elapsed);
      schedule();
    }

    const unsubscribe = engine.subscribe(schedule);
    document.addEventListener('visibilitychange', visibilityChanged);
    window.addEventListener('study-visibility-change', visibilityChanged);
    visibilityChanged();
    return () => {
      stop();
      unsubscribe();
      document.removeEventListener('visibilitychange', visibilityChanged);
      window.removeEventListener('study-visibility-change', visibilityChanged);
    };
  }, [engine]);

  return { engine, snapshot };
}
