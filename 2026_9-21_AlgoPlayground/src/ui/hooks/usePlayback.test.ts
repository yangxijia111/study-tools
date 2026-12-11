import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { usePlayback } from './usePlayback';

afterEach(() => {
  delete document.documentElement.dataset.suiteActive;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('usePlayback', () => {
  it('只在可见播放期间保留一个时钟，回到模块时不补过期的帧', () => {
    const callbacks = new Map<number, FrameRequestCallback>();
    let nextId = 0;
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callbacks.set(++nextId, callback);
      return nextId;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => callbacks.delete(id));

    function frame(now: number) {
      const [id, callback] = [...callbacks][0];
      callbacks.delete(id);
      act(() => callback(now));
    }

    function setVisible(visible: boolean) {
      document.documentElement.dataset.suiteActive = String(visible);
      window.dispatchEvent(new Event('study-visibility-change'));
    }

    const { result, unmount } = renderHook(() => usePlayback(12, 'example'));
    expect(callbacks.size).toBe(0);
    act(() => result.current.engine.play());
    expect(callbacks.size).toBe(1);
    frame(0);
    frame(500);
    expect(result.current.snapshot.index).toBe(1);
    expect(callbacks.size).toBe(1);
    act(() => setVisible(false));
    expect(callbacks.size).toBe(0);
    expect(result.current.snapshot.playing).toBe(false);
    act(() => setVisible(true));
    expect(callbacks.size).toBe(0);
    expect(result.current.snapshot.index).toBe(1);
    act(() => result.current.engine.play());
    frame(20_000);
    expect(result.current.snapshot.index).toBe(1);
    frame(21_000);
    expect(result.current.snapshot.index).toBe(2);
    act(() => result.current.engine.pause());
    expect(callbacks.size).toBe(0);
    unmount();
  });
});
