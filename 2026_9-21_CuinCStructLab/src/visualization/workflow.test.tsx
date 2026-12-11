import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Step } from '../core/types';
import { VisualizationShell } from './VisualizationShell';
import { LINEAR_LABS, resolveOpParams } from './labs';

function sequence(value: number): Array<Step<{ value: number }>> {
  return [0, 1].map((id) => ({ id, type: 'info', title: `step ${id}`, description: '', codeLine: 0, variables: [], memory: { cells: [], simulated: true }, callStack: [], highlight: [], beforeState: { value: value + id }, afterState: { value: value + id + 1 } }));
}

describe('连续实验的状态一致性', () => {
  it('同样步数的新操作复位播放器并展示新的快照', () => {
    const state = (value: { value: number } | null) => <div data-testid="snapshot">{value?.value}</div>;
    const first = sequence(10);
    const { rerender } = render(<VisualizationShell steps={first} codeTitle="test" codeLines={[]} renderState={state} />);
    fireEvent.click(screen.getByRole('button', { name: '下一步' }));
    expect(screen.getByTestId('snapshot')).toHaveTextContent('11');
    rerender(<VisualizationShell steps={sequence(50)} codeTitle="test" codeLines={[]} renderState={state} />);
    expect(screen.getByTestId('snapshot')).toHaveTextContent('50');
    fireEvent.click(screen.getByRole('button', { name: '下一步' }));
    expect(screen.getByTestId('snapshot')).toHaveTextContent('51');
  });

  it('未编辑的表单默认值实际传给链表操作', () => {
    const lab = LINEAR_LABS.find((item) => item.id === 'list')!;
    const operation = lab.ops[0]!;
    const values = resolveOpParams(operation.params, {});
    expect(values.value).toBe('5');
    const result = operation.run(lab.parseInit('10 20 30') as never, values);
    expect(result.ok).toBe(true);
    expect(result.steps.at(-1)?.afterState).toHaveProperty('nodes');
    expect(JSON.stringify(result.steps.at(-1)?.afterState)).toContain('"value":5');
  });

  it('无效数字拒绝执行，显式零值保留', () => {
    const params = [{ key: 'value', label: '值', kind: 'number' as const, default: '5' }];
    expect(() => resolveOpParams(params, { value: '' })).toThrow('有效数字');
    expect(() => resolveOpParams(params, { value: 'NaN' })).toThrow('有效数字');
    expect(resolveOpParams(params, { value: '0' })).toEqual({ value: '0' });
  });
});
