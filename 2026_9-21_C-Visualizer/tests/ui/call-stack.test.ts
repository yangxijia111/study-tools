import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CallStackPanel } from '../../src/ui/Panels';
import { NativeCallStackPanel } from '../../src/ui/NativeApp';
import type { ExecutionStep } from '../../src/core/steps';
import type { Snapshot } from '../../src/core/values';

vi.mock('../../src/ui/CodeEditor', () => ({ default: () => null }));

const snapshot: Snapshot = {
  scopes: [{ id: 1, kind: 'function', label: 'main', parent: null, vars: [{ name: 'total', type: 'int', address: 1 }] }],
  cells: { 1: { type: 'int', value: 3 } }, callStack: [{ functionName: 'main', scopeId: 1, callLine: 1 }], nextAddress: 2, output: '3'
};
function step(status: ExecutionStep['status']): ExecutionStep {
  return { id: 1, line: 2, endLine: 2, statementType: 'return', snapshot, changed: { addresses: [], scopeIds: [] }, flowEvents: [], description: '返回', status };
}

describe('调用栈组件的结束快照提示', () => {
  it('浏览器最后帧保留原有变量并说明程序已结束', () => {
    const before = JSON.stringify(snapshot);
    const html = renderToStaticMarkup(createElement(CallStackPanel, { snap: snapshot, step: step('program-end') }));
    expect(html).toContain('程序已结束');
    expect(html).toContain('结束前最后一帧快照');
    expect(html).toContain('total=3');
    expect(html).toContain('不是仍在运行的实时调用栈');
    expect(JSON.stringify(snapshot)).toBe(before);
  });
  it('浏览器中间帧显示历史回放而不误报结束', () => {
    const html = renderToStaticMarkup(createElement(CallStackPanel, { snap: snapshot, step: step('ok'), position: '第 2 步' }));
    expect(html).toContain('历史回放快照');
    expect(html).toContain('第 2 步');
    expect(html).not.toContain('程序已结束');
  });
  it('原生最后帧显示结束前快照，向前回放恢复历史提示', () => {
    const props = { step: { line: 2, frames: [{ function: 'main', line: 2, variables: [{ name: 'total', value: '3' }] }], output: '3' }, resultStatus: 'completed', lastFrame: true };
    const finalHtml = renderToStaticMarkup(createElement(NativeCallStackPanel, props));
    expect(finalHtml).toContain('程序已结束');
    expect(finalHtml).toContain('结束前最后一帧快照');
    expect(finalHtml).toContain('total');
    const pastHtml = renderToStaticMarkup(createElement(NativeCallStackPanel, { ...props, lastFrame: false }));
    expect(pastHtml).toContain('历史回放快照');
    expect(pastHtml).not.toContain('程序已结束');
  });
  it('原生错误终态不显示正常结束提示', () => {
    const html = renderToStaticMarkup(createElement(NativeCallStackPanel, { step: { line: 2, frames: [], output: '' }, resultStatus: 'runtime-error', lastFrame: true }));
    expect(html).not.toContain('程序已结束');
    expect(html).toContain('此快照没有活动调用帧');
  });
});
