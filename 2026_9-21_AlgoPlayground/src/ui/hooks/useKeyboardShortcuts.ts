/**
 * 全局键盘快捷键：空格=播放/暂停，←/→=上一步/下一步，R=重播。
 * 焦点在输入控件上时不拦截。
 */
import { useEffect } from 'react';
import type { PlaybackEngine } from '../../core/player/engine';

export function useKeyboardShortcuts(engine: PlaybackEngine): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // 带修饰键的组合（Ctrl/Cmd+R 刷新、Ctrl+→ 词跳转等）属于浏览器/系统快捷键，不拦截
      if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (target?.isContentEditable || target?.closest('[role="slider"], [role="textbox"], [role="dialog"]')) return;
      // 焦点在按钮上时空格/回车应触发按钮本身，避免双重动作
      if (target && target.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return;
      switch (e.key) {
        case ' ':
          e.preventDefault();
          engine.toggle();
          break;
        case 'ArrowRight':
          e.preventDefault();
          engine.next();
          break;
        case 'ArrowLeft':
          e.preventDefault();
          engine.prev();
          break;
        case 'r':
        case 'R':
          engine.restart();
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [engine]);
}
