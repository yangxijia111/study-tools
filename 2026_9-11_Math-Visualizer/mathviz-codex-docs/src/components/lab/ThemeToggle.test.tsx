import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ThemeToggle } from './ThemeToggle';

describe('数学实验室主题', () => {
  beforeEach(() => { localStorage.clear(); document.documentElement.dataset.mathTheme = 'dark'; });
  afterEach(() => { cleanup(); localStorage.clear(); delete document.documentElement.dataset.mathTheme; });
  it('默认夜间模式并可切换、保存和恢复日间模式', () => {
    const first = render(<ThemeToggle />);
    fireEvent.click(screen.getByRole('button', { name: '切换为日间模式' }));
    expect(document.documentElement.dataset.mathTheme).toBe('light');
    expect(localStorage.getItem('mathviz.theme.v1')).toBe('light');
    first.unmount();
    document.documentElement.dataset.mathTheme = 'dark';
    render(<ThemeToggle />);
    expect(document.documentElement.dataset.mathTheme).toBe('light');
    fireEvent.click(screen.getByRole('button', { name: '切换为夜间模式' }));
    expect(document.documentElement.dataset.mathTheme).toBe('dark');
    expect(localStorage.getItem('mathviz.theme.v1')).toBe('dark');
  });
});
