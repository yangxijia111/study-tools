import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SortInputEditor } from './SortInputEditor';

describe('排序输入的真实操作', () => {
  it('大小与当前数组一致，换一批立即提交新数据', () => {
    const commit = vi.fn();
    render(<SortInputEditor value={{ type: 'sort', array: [3, 2, 1] }} onCommit={commit} />);
    expect(screen.getByLabelText('数组大小')).toHaveValue('3');
    fireEvent.click(screen.getByRole('button', { name: /换一批/ }));
    expect(commit).toHaveBeenCalledOnce();
    expect(commit.mock.calls[0][0].array).toHaveLength(3);
    expect(screen.getByLabelText('自定义数组')).toHaveValue(commit.mock.calls[0][0].array.join(', '));
    fireEvent.click(screen.getByRole('button', { name: /换一批/ }));
    expect(commit.mock.calls[1][0].array).not.toEqual(commit.mock.calls[0][0].array);
  });

  it('非法输入不替换已运行的数据，有效输入同步大小', () => {
    const commit = vi.fn();
    render(<SortInputEditor value={{ type: 'sort', array: [3, 2, 1] }} onCommit={commit} />);
    fireEvent.change(screen.getByLabelText('自定义数组'), { target: { value: '1, wrong' } });
    fireEvent.click(screen.getByRole('button', { name: '应用' }));
    expect(screen.getByRole('alert')).toBeVisible();
    expect(commit).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('自定义数组'), { target: { value: '2, 9' } });
    fireEvent.keyDown(screen.getByLabelText('自定义数组'), { key: 'Enter' });
    expect(commit).toHaveBeenCalledWith({ type: 'sort', array: [2, 9] });
    expect(screen.getByLabelText('数组大小')).toHaveValue('2');
  });
});
