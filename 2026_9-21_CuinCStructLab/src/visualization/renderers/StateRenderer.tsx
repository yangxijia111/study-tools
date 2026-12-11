/**
 * 状态渲染器分发：按 state.kind 选择渲染器（VISUALIZATION_SPEC §5）。
 */
import type { ListState, Step, VisualState } from '../../core/types';
import { ArrayView, BarsView } from './ArrayView';
import { ListView } from './ListView';
import { QueueView, StackView } from './LinearViews';
import { HeapView, TreeView } from './TreeViews';
import { GraphView } from './GraphView';
import { HashView, StringView } from './StringHashViews';
import { SequenceView } from './SequenceView';

export function StateRenderer({
  state,
  highlight,
  variant = 'auto',
  step,
  initialState,
  finalState,
}: {
  state: VisualState | null;
  highlight: string[];
  /** 排序用 bars */
  variant?: 'auto' | 'bars';
  step?: Step | null;
  initialState?: VisualState | null;
  finalState?: VisualState | null;
}): React.ReactElement {
  if (state === null) {
    return <div className="renderer-empty">尚无数据：请先初始化并执行操作</div>;
  }
  switch (state.kind) {
    case 'array':
      if (state.label === 'L.data' && variant !== 'bars') return <SequenceView state={state} highlight={highlight} step={step} />;
      return variant === 'bars' ? <BarsView state={state} highlight={highlight} /> : <ArrayView state={state} highlight={highlight} />;
    case 'list':
      return <ListView state={state} highlight={highlight} step={step?.afterState.kind === 'list' ? step as Step<ListState> : null}
        scene={initialState?.kind === 'list' && finalState?.kind === 'list' ? { initial: initialState, final: finalState } : undefined} />;
    case 'stack':
      return <StackView state={state} highlight={highlight} />;
    case 'queue':
      return <QueueView state={state} highlight={highlight} />;
    case 'tree':
      return <TreeView state={state} highlight={highlight} />;
    case 'heap':
      return <HeapView state={state} highlight={highlight} />;
    case 'graph':
      return <GraphView state={state} highlight={highlight} />;
    case 'string':
      return <StringView state={state} highlight={highlight} />;
    case 'hash':
      return <HashView state={state} highlight={highlight} />;
    default: {
      const never: never = state;
      void never;
      return <div className="renderer-empty">未知状态</div>;
    }
  }
}
