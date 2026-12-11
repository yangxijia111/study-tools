"use client";

import { useEffect, useSyncExternalStore } from 'react';
import { readSuiteTheme, subscribeSuiteTheme } from '../../../../../desktop/ui/design/suite-theme.js';

type Theme = 'dark' | 'light';
const STORAGE_KEY = 'mathviz.theme.v1';
const CHANGE_EVENT = 'mathviz-theme-change';
let sessionTheme: Theme = 'dark';
function snapshot(): Theme {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === 'light' || saved === 'dark' ? saved : sessionTheme;
  } catch { return sessionTheme; }
}
function subscribe(callback: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, callback);
  window.addEventListener('storage', callback);
  return () => { window.removeEventListener(CHANGE_EVENT, callback); window.removeEventListener('storage', callback); };
}
function serverSnapshot(): Theme { return 'dark'; }

export function ThemeToggle(): React.JSX.Element {
  const localTheme = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  const suiteTheme = useSyncExternalStore(subscribeSuiteTheme, readSuiteTheme, () => null);
  const theme = suiteTheme ?? localTheme;
  useEffect(() => {
    document.documentElement.dataset.mathTheme = theme;
  }, [theme]);
  function toggle(): void {
    const next = theme === 'dark' ? 'light' : 'dark';
    sessionTheme = next;
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* 当前会话仍可切换。 */ }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }
  return <button type="button" className="theme-toggle" onClick={toggle} aria-label={theme === 'dark' ? '切换为日间模式' : '切换为夜间模式'}>
    <span aria-hidden="true">{theme === 'dark' ? '☀' : '☾'}</span> {theme === 'dark' ? '日间模式' : '夜间模式'}
  </button>;
}
