import { useEffect, useState, useSyncExternalStore } from 'react';
import { readSuiteTheme, subscribeSuiteTheme } from '../../../desktop/ui/design/suite-theme.js';

// 主题（白天/黑夜）偏好：纯解析逻辑 + 浏览器读写（DOM 隔离，便于单测）
export type ThemeMode = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'cv-theme';

/** 由「已存偏好 + 系统是否偏好深色」解析初始模式：无有效存储值时跟随系统 */
export function resolveTheme(stored: string | null, systemPrefersDark: boolean): ThemeMode {
  if (stored === 'light' || stored === 'dark') return stored;
  return systemPrefersDark ? 'dark' : 'light';
}

/** 顶栏切换按钮：浅色 ⇄ 深色 */
export function toggleTheme(current: ThemeMode): ThemeMode {
  return current === 'dark' ? 'light' : 'dark';
}

/** 读取已存偏好；隐私模式/存储禁用时按无存储处理 */
function readStoredTheme(): string | null {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** 浏览器初始读取：localStorage 优先，其次系统偏好；异常（隐私模式等）回退浅色 */
export function readInitialTheme(): ThemeMode {
  const systemPrefersDark =
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;
  return resolveTheme(readStoredTheme(), systemPrefersDark);
}

/** 应用主题：写到 <html data-theme>（CSS 变量随之切换），并持久化偏好 */
export function applyTheme(mode: ThemeMode): void {
  document.documentElement.dataset.theme = mode;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // 隐私模式/存储禁用：仅本次会话生效
  }
}

export function useExecutionTheme() {
  const [localTheme, setLocalTheme] = useState(readInitialTheme);
  const suiteTheme = useSyncExternalStore(subscribeSuiteTheme, readSuiteTheme);
  const theme = suiteTheme ?? localTheme;
  useEffect(() => {
    if (suiteTheme) document.documentElement.dataset.theme = suiteTheme;
    else applyTheme(theme);
  }, [theme, suiteTheme]);
  return { theme, toggle: () => setLocalTheme(toggleTheme) };
}
