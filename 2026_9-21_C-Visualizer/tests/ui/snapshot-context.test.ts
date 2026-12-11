import { describe, expect, it } from 'vitest';
import { describeSnapshotContext } from '../../src/ui/snapshot-context';

describe('调用栈快照语义', () => {
  it('程序正常结束时明确标示最后一帧是结束前快照', () => {
    expect(describeSnapshotContext({ hasSnapshot: true, running: false, programEndedAtSelectedFrame: true })).toEqual({
      title: '程序已结束',
      description: '下方是结束前最后一帧快照，保留终止前的调用帧与变量；这不是仍在运行的实时调用栈。'
    });
  });

  it('回放中说明所见为带步骤位置的历史状态', () => {
    expect(describeSnapshotContext({ hasSnapshot: true, running: false, programEndedAtSelectedFrame: false, position: '第 3 步' })).toEqual({
      title: '历史回放快照',
      description: '当前显示第 3 步的历史状态，不是实时调用栈。'
    });
  });

  it('执行轨迹尚未就绪时不称作实时栈', () => {
    expect(describeSnapshotContext({ hasSnapshot: false, running: true, programEndedAtSelectedFrame: false }).title).toBe('正在执行');
  });

  it('无历史状态时明确说明尚无快照', () => {
    expect(describeSnapshotContext({ hasSnapshot: false, running: false, programEndedAtSelectedFrame: false }).title).toBe('暂无调用栈快照');
  });
});
