import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getLearningStore, initLearningStore } from '../../core/storage/store';
import { LEARNING_SECTIONS } from '../../core/learning/path';
import { WelcomeCard } from './WelcomeCard';

beforeEach(() => initLearningStore(null));
afterEach(() => {
  cleanup();
  getLearningStore().dispose();
});

function renderWelcome() {
  return render(<StrictMode><MemoryRouter><WelcomeCard /></MemoryRouter></StrictMode>);
}

describe('WelcomeCard keyboard access', () => {
  it('沿用可跳过的首次引导，并从课程数据展示章节总数', async () => {
    const user = userEvent.setup();
    const view = renderWelcome();
    expect(screen.getByText(new RegExp(`${LEARNING_SECTIONS.length} 章路线`))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '跳过' }));
    expect(getLearningStore().getProfile().settings.welcomeDone).toBe(true);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    view.unmount();
    renderWelcome();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens with the recommended action focused and keeps Tab in the dialog', async () => {
    const user = userEvent.setup();
    renderWelcome();
    const firstAction = screen.getByRole('link', { name: '从冒泡排序开始' });
    const close = screen.getByRole('button', { name: '关闭欢迎' });
    const skip = screen.getByRole('button', { name: '跳过' });
    expect(firstAction).toHaveFocus();
    await user.tab({ shift: true });
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(skip).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
  });

  it('Escape dismisses and restores the previous focused control', async () => {
    const user = userEvent.setup();
    render(<button type="button">返回学习</button>);
    const previous = screen.getByRole('button', { name: '返回学习' });
    previous.focus();
    renderWelcome();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(previous).toHaveFocus();
    expect(getLearningStore().getProfile().settings.welcomeDone).toBe(true);
  });

  it('the close control dismisses without changing the existing start actions', async () => {
    const user = userEvent.setup();
    renderWelcome();
    expect(screen.getByRole('link', { name: '查看完整学习路线' })).toHaveAttribute('href', '/learn');
    expect(screen.getByRole('link', { name: '从冒泡排序开始' })).toHaveAttribute('href', '/sorting/bubble-sort');
    await user.click(screen.getByRole('button', { name: '关闭欢迎' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
