/**
 * 数组 / 顺序表渲染器（VISUALIZATION_SPEC §5.1）。
 * [1][2][3] 格子样式：上方 index、格内 value；写操作突出 旧值→新值。
 */
import { useContext, useState } from 'react';
import type { ArrayCell, ArrayState } from '../../core/types';
import { MotionContext, useMotionItems } from '../engine/motion';

const FLAG_CLASS: Record<string, string> = {
  comparing: 'flag-comparing',
  swapping: 'flag-swapping',
  sorted: 'flag-sorted',
  pivot: 'flag-pivot',
  writing: 'flag-writing',
  visited: 'flag-visited',
  inRange: 'flag-inrange',
  removed: 'flag-removed',
};

interface ValueToken {
  id: string;
  cell: ArrayCell;
  index: number;
  origin: number;
}

/** 槽位 ID 属于内存地址；显示元素另编号，重复值也不会共用身份。 */
function useValueTokens(cells: ArrayCell[]): ValueToken[] {
  const { revision } = useContext(MotionContext);
  const create = (): { cells: ArrayCell[]; revision: number; serial: number; tokens: ValueToken[] } => ({
    cells, revision, serial: cells.length,
    tokens: cells.filter((cell) => cell.value !== null).map((cell, index) => ({ id: `value-${index}`, cell, index: cells.indexOf(cell), origin: cells.indexOf(cell) })),
  });
  const [layout, setLayout] = useState(create);
  if (layout.cells !== cells || layout.revision !== revision) {
    if (layout.revision !== revision) setLayout(create());
    else {
      const available = new Set(layout.tokens);
      const selected = new Map<number, ValueToken>();
      // 先固定同值同位置的元素，复制写入不会误把源格搬走。
      cells.forEach((cell, index) => {
        const token = layout.tokens.find((old) => old.index === index && old.cell.value === cell.value);
        if (token) { selected.set(index, token); available.delete(token); }
      });
      let serial = layout.serial;
      const tokens = cells.flatMap((cell, index) => {
        if (cell.value === null) return [];
        const previous = selected.get(index) ?? [...available].find((old) => old.cell.value === cell.value);
        if (previous) available.delete(previous);
        return [{ id: previous?.id ?? `value-${serial++}`, cell, index, origin: previous?.index ?? index }];
      });
      setLayout({ cells, revision, serial, tokens });
    }
  }
  return layout.tokens;
}

export function ArrayView({ state, highlight }: { state: ArrayState; highlight: string[] }): React.ReactElement {
  const showCapacity = state.capacity > state.size;
  const tokens = useValueTokens(state.cells);
  const values = useMotionItems(tokens.map((token) => ({
    id: token.id, data: token, x: token.index * 64, y: 22,
    enterFrom: { x: token.origin * 64, y: -16 }, exitTo: { x: token.index * 64, y: 62 },
  })));
  return (
    <div className="array-view" role="img" aria-label={`数组 ${state.label}，共 ${state.cells.length} 格`}>
      <div className="array-motion-scene" style={{ position: 'relative', width: Math.max(256, state.cells.length * 64), height: 100 }}>
        <div className="array-cells" style={{ position: 'absolute', left: 0, top: 0, gap: 0 }}>
          {state.cells.map((cell, i) => <div key={cell.id} className="array-cell-wrap" style={{ width: 64 }}>
            <div className="array-index">{i}</div>
            <div className={`array-cell${i >= state.size ? ' unused' : ''}`} style={{ width: 60, height: 56, boxSizing: 'border-box' }} aria-hidden="true">{cell.value === null ? '∅' : ''}</div>
          </div>)}
        </div>
        {values.map(({ id, data: { cell, index }, x, y, opacity, phase }) => <div
          key={id} className={`array-cell ${cell.flags.map((f) => FLAG_CLASS[f] ?? '').join(' ')}${highlight.includes(cell.id) ? ' hl' : ''}${index >= state.size ? ' unused' : ''}`}
          data-id={cell.id} data-motion-id={id} data-motion-phase={phase}
          title={String(cell.value)}
          style={{ position: 'absolute', left: 0, top: 0, width: 60, height: 56, boxSizing: 'border-box', transform: `translate(${x}px, ${y}px)`, opacity }}
        >{cell.value}</div>)}
      </div>
      <div className="array-meta">
        <span className="array-label">{state.label}</span>
        <span>size = {state.size}{showCapacity ? ` / capacity = ${state.capacity}` : ''}</span>
        {state.range !== undefined && <span className="array-range">当前区间 [{state.range[0]}, {state.range[1]}]</span>}
      </div>
    </div>
  );
}

/** 柱状图显示真实元素换位；高度和横坐标共同插值。 */
export function BarsView({ state, highlight, showCandidateRange = false }: {
  state: ArrayState | null;
  highlight: string[];
  showCandidateRange?: boolean;
}): React.ReactElement {
  if (state === null || state.cells.length === 0) return <div className="renderer-empty">请输入数据以查看排序动画。</div>;
  return <AnimatedBars state={state} highlight={highlight} showCandidateRange={showCandidateRange} />;
}

function AnimatedBars({ state, highlight, showCandidateRange }: {
  state: ArrayState; highlight: string[]; showCandidateRange: boolean;
}): React.ReactElement {
  const max = Math.max(...state.cells.map((c) => Math.abs(c.value ?? 0)), 1);
  const stride = Math.max(28, Math.min(56, 720 / state.cells.length));
  const tokens = useValueTokens(state.cells);
  const values = useMotionItems(tokens.map((token) => ({
    id: token.id, data: token, x: token.index * stride, y: Math.max(Math.abs(token.cell.value ?? 0) / max * 140, 6),
    enterFrom: { x: token.origin * stride, y: 0 }, exitTo: { x: token.index * stride, y: 0 },
  })));
  const bars = <div className="bars-view" role="img" aria-label="排序柱状图">
    <div className="bars-motion-scene" style={{ position: 'relative', flex: 'none', width: state.cells.length * stride, height: 200, margin: '0 auto' }}>
      {state.cells.map((cell, index) => <span key={cell.id} className="bar-index" style={{ position: 'absolute', bottom: 0, left: index * stride, width: stride, textAlign: 'center' }}>{index}</span>)}
      {values.map(({ id, data: { cell }, x, y, opacity, phase }) => <div key={id} className="bar-wrap"
        data-motion-id={id} data-motion-phase={phase}
        style={{ position: 'absolute', bottom: 22, left: 0, width: stride - 7, transform: `translateX(${x}px)`, opacity }}>
        <span className="bar-value">{cell.value}</span>
        <div className={`bar ${cell.flags.map((f) => FLAG_CLASS[f] ?? '').join(' ')}${highlight.includes(cell.id) ? ' hl' : ''}`}
          style={{ height: Math.max(0, y) }} data-id={cell.id} />
      </div>)}
    </div>
  </div>;
  if (!showCandidateRange) return bars;
  const range = state.range;
  return <div className="bars-with-range"><div className="bar-range-caption">{range && `剩余候选下标 [${range[0]}, ${range[1]}]`}</div>{bars}</div>;
}
