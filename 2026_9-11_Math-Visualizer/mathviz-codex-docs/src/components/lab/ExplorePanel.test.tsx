import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useStore } from 'zustand';
import { createLabStore, MAX_EXPRESSIONS } from '@/stores/lab-store';
import { ExplorePanel } from './ExplorePanel';

let store: ReturnType<typeof createLabStore>;
vi.mock('@/stores/LabProvider', () => ({
  useLabStore: () => store,
  useLab: <T,>(selector: (state: ReturnType<typeof store.getState>) => T) => useStore(store, selector),
}));
beforeEach(() => {
  store = createLabStore();
  HTMLDialogElement.prototype.showModal = function (): void { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function (): void { this.removeAttribute('open'); };
});

it('使用空表达式开始探索，再次添加时保留已有公式', () => {
  render(<ExplorePanel/>);
  fireEvent.click(screen.getByRole('button', { name: /看见函数的形状/ }));
  expect(store.getState().expressions).toHaveLength(1);
  expect(store.getState().expressions[0]).toMatchObject({ rawLatex: 'x^2', status: 'valid' });
  fireEvent.click(screen.getByRole('button', { name: /让波形随你变化/ }));
  expect(store.getState().expressions.map(e => e.rawLatex)).toEqual(['x^2', String.raw`a\sin(x)`]);
  expect(store.getState().parameters.a.value).toBe(1);
});

it('保留非法草稿；示例开启对应实验，模式切换保留公式', () => {
  store.getState().draft('expression-1', 'x+');
  render(<ExplorePanel/>);
  fireEvent.click(screen.getByRole('button', { name: /理解瞬间的变化/ }));
  expect(store.getState().expressions[0].rawLatex).toBe('x+');
  expect(store.getState().derivative.enabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: '积分' }));
  expect(store.getState().integral.enabled).toBe(true);
  expect(store.getState().derivative.enabled).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: '函数绘图' }));
  expect(store.getState().integral.enabled).toBe(false);
  expect(store.getState().expressions).toHaveLength(2);
});

it('搜索支持关键字和空结果，选择示例关闭对话框', () => {
  render(<ExplorePanel/>);
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  expect(screen.getByRole('dialog')).toBeVisible();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'missing-example' } });
  expect(screen.getByText(/没有找到匹配示例/)).toBeVisible();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'TAYLOR' } });
  fireEvent.click(screen.getByRole('button', { name: /用多项式描绘世界/ }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(store.getState().taylor.enabled).toBe(true);
  expect(store.getState().expressions[0].status).toBe('valid');
});

it('达到上限时禁用添加，仍可搜索且不更改已有公式', () => {
  for (let index = 0; index < MAX_EXPRESSIONS; index++) {
    if (index) store.getState().add();
    store.getState().draft(store.getState().activeId!, 'x');
  }
  render(<ExplorePanel/>);
  const before = store.getState().expressions;
  expect(screen.getByRole('button', { name: /看见函数的形状/ })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: /今天，想探索什么/ }));
  expect(screen.getByRole('searchbox')).toBeVisible();
  expect(screen.getByRole('button', { name: /一步步找到零点/ })).toBeDisabled();
  expect(store.getState().expressions).toBe(before);
});

it('隐藏的空白行用于示例后重新显示，不新增多余表达式', () => {
  store.getState().toggle('expression-1');
  render(<ExplorePanel/>);
  fireEvent.click(screen.getByRole('button', { name: /看见函数的形状/ }));
  expect(store.getState().expressions).toHaveLength(1);
  expect(store.getState().expressions[0]).toMatchObject({ visible: true, status: 'valid', rawLatex: 'x^2' });
});
