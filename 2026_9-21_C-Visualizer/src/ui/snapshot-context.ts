export interface SnapshotContextInput {
  hasSnapshot: boolean
  running: boolean
  programEndedAtSelectedFrame: boolean
  position?: string
}

export interface SnapshotContext {
  title: string
  description: string
}

/** 说明当前调用栈面板展示的是实时状态还是执行轨迹快照。 */
export function describeSnapshotContext(input: SnapshotContextInput): SnapshotContext {
  if (input.programEndedAtSelectedFrame) {
    return {
      title: '程序已结束',
      description: '下方是结束前最后一帧快照，保留终止前的调用帧与变量；这不是仍在运行的实时调用栈。'
    }
  }
  if (input.hasSnapshot) {
    return {
      title: '历史回放快照',
      description: `${input.position ? `当前显示${input.position}的` : ''}历史状态，不是实时调用栈。`
    }
  }
  if (input.running) {
    return {
      title: '正在执行',
      description: '执行轨迹尚未就绪，当前没有可查看的调用栈快照。'
    }
  }
  return {
    title: '暂无调用栈快照',
    description: '运行或调试后，可在这里查看执行轨迹中的调用栈状态。'
  }
}
