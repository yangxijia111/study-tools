/**
 * 主题状态：dark 默认，light 可切换，持久化到 localStorage（STATE_SPEC §4）。
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { readSuiteTheme, subscribeSuiteTheme } from '../../../../desktop/ui/design/suite-theme.js';

export type Theme = 'dark' | 'light';

const STORAGE_KEY = 'algoplayground-theme';

function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // localStorage 不可用时使用默认
  }
  return 'dark';
}

export function useTheme(): { theme: Theme; toggle: () => void } {
  const [localTheme, setTheme] = useState<Theme>(initialTheme);
  const suiteTheme = useSyncExternalStore(subscribeSuiteTheme, readSuiteTheme);
  const theme = suiteTheme ?? localTheme;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    if (suiteTheme) return;
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // 忽略持久化失败
    }
  }, [theme, suiteTheme]);

  return { theme, toggle: () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')) };
}
