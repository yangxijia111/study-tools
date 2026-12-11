import { useEffect, type Dispatch, type SetStateAction } from 'react';
import { advancePlaying, nextStep, playButtonAction, prevStep } from './playback';

function isVisible() {
  return !document.hidden && document.documentElement.dataset.suiteActive !== 'false';
}

function subscribeVisibility(update: () => void) {
  document.addEventListener('visibilitychange', update);
  window.addEventListener('study-visibility-change', update);
  return () => {
    document.removeEventListener('visibilitychange', update);
    window.removeEventListener('study-visibility-change', update);
  };
}

interface TracePlayback {
  index: number;
  total: number;
  speed: number;
  playing: boolean;
  locked: boolean;
  setIndex: Dispatch<SetStateAction<number>>;
  setPlaying: Dispatch<SetStateAction<boolean>>;
}

export function useTracePlayback({ index, total, speed, playing, locked, setIndex, setPlaying }: TracePlayback) {
  useEffect(() => subscribeVisibility(() => {
    if (!isVisible()) setPlaying(false);
  }), [setPlaying]);

  useEffect(() => {
    if (!playing || locked || !isVisible()) return;
    const next = advancePlaying(index, total);
    const timer = setTimeout(() => {
      if (!isVisible()) return;
      if (next !== null) setIndex(next);
      if (next === null || next === total - 1) setPlaying(false);
    }, 1000 / speed);
    return () => clearTimeout(timer);
  }, [index, total, speed, playing, locked, setIndex, setPlaying]);

  useEffect(() => {
    if (locked) return;
    function onKey(event: KeyboardEvent) {
      if (!isVisible() || event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('input, select, textarea, [contenteditable], [role="dialog"], dialog')) return;
      if (event.key === 'ArrowRight' && index < total - 1) {
        setIndex(value => nextStep(value, total));
        setPlaying(false);
      } else if (event.key === 'ArrowLeft' && index > 0) {
        setIndex(prevStep);
        setPlaying(false);
      } else if (event.key === ' ' && !event.repeat && !target?.closest('button, a, summary')) {
        const action = playButtonAction(index, total, playing);
        setIndex(action.step);
        setPlaying(action.play);
      } else {
        return;
      }
      event.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, total, playing, locked, setIndex, setPlaying]);
}
