// 主题偏好（白天/黑夜）纯逻辑回归测试
// 覆盖：存储值优先、无存储跟随系统、非法值回退系统、切换往返
import { describe, expect, it } from 'vitest';
import { resolveTheme, toggleTheme, THEME_STORAGE_KEY } from '../src/ui/theme';

describe('resolveTheme：初始模式解析', () => {
  it('已有有效存储值：存储优先（不与系统偏好冲突）', () => {
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
  });

  it('无存储值：跟随系统偏好', () => {
    expect(resolveTheme(null, true)).toBe('dark');
    expect(resolveTheme(null, false)).toBe('light');
  });

  it('非法存储值（含旧版本/手改）：按无存储处理，跟随系统', () => {
    expect(resolveTheme('purple', true)).toBe('dark');
    expect(resolveTheme('', false)).toBe('light');
  });
});

describe('toggleTheme：顶栏切换按钮', () => {
  it('浅色 ⇄ 深色 往返', () => {
    expect(toggleTheme('light')).toBe('dark');
    expect(toggleTheme('dark')).toBe('light');
    expect(toggleTheme(toggleTheme('dark'))).toBe('dark');
  });
});

describe('THEME_STORAGE_KEY：与 index.html 首屏脚本约定一致', () => {
  it('键名为 cv-theme', () => {
    expect(THEME_STORAGE_KEY).toBe('cv-theme');
  });
});
