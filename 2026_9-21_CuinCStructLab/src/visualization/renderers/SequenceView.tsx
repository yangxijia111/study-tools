import { useId } from 'react';
import type { ArrayCell, ArrayState, Step } from '../../core/types';
import { useMotionItems } from '../engine/motion';

const STRIDE = 72;
const START = 28;

/** 连续内存中的赋值轨迹：箭头表示复制方向，不能把顺序表画成链式指针。 */
export function SequenceView({ state, highlight, step }: { state: ArrayState; highlight: string[]; step?: Step | null }): React.ReactElement {
  const marker = `copy-${useId().replace(/:/g, '')}`;
  const change = step?.arrayChange;
  const relocating = change?.kind === 'relocate';
  const width = Math.max(470, START * 2 + STRIDE * Math.max(state.cells.length, state.relocation?.capacity ?? 0));
  const copy = change?.from !== undefined && change.to !== undefined;
  const from = START + (change?.from ?? 0) * STRIDE + 30;
  const to = START + (change?.to ?? 0) * STRIDE + 30;
  const path = relocating ? `M ${from} 139 L ${to} 289` : `M ${from} 139 Q ${(from + to) / 2} 39 ${to} 139`;
  const motionId = `copy-${step?.id ?? -1}`;
  const transfers = useMotionItems(copy ? [{
    id: motionId, data: { from, to, relocating, value: change?.value }, x: 1, y: 0,
    enterFrom: { x: 0, y: 0 }, exitTo: { x: 1, y: 0 },
  }] : []);
  const arriving = transfers.some((item) => item.id === motionId && item.phase === 'enter');
  const row = (cells: ArrayCell[], y: number, name: string, newBlock = false): React.ReactElement => <div className={`sequence-row${state.relocation?.oldFreed && !newBlock ? ' old-block-freed' : ''}`} style={{ top: y }}>
    <span className="sequence-row-label">{name}</span>
    <div className="array-cells">{cells.map((cell, index) => {
      const target = change?.to === index && (relocating ? newBlock : !newBlock);
      const source = change?.from === index && !newBlock;
      const unused = !newBlock && index >= state.size;
      return <div className="array-cell-wrap" key={cell.id}>
        <div className="array-index"><span>{index}</span><small>第 {index + 1} 位</small></div>
        <div className={`array-cell${unused ? ' unused' : ''}${source ? ' copy-source' : ''}${target ? ' copy-target' : ''}${highlight.includes(cell.id) ? ' hl' : ''}`} data-id={newBlock ? `new-${cell.id}` : cell.id} data-value={cell.value ?? ''}>
          <span>{target && arriving ? (change?.beforeValue ?? '∅') : (cell.value ?? '∅')}</span>
          {target && change?.beforeValue !== undefined && change.beforeValue !== null && <small className="sequence-old-value">原 {change.beforeValue}</small>}
        </div>
        <span className="sequence-cell-status">{source ? '复制源' : target ? '写入此格' : newBlock ? (cell.value === null ? '待复制' : '已复制') : unused ? '备用槽' : '有效元素'}</span>
      </div>;
    })}</div>
  </div>;
  return <div className="sequence-view" role="img" aria-label="顺序表逐格搬移演示">
    <div className="sequence-badges"><span>连续内存</span><span>下标从 0 起</span><span>位序 i = pos + 1</span></div>
    <div className="sequence-scene" style={{ width, height: state.relocation ? 380 : 245 }}>
      {(copy || transfers.some((item) => item.phase !== 'present')) && <svg className="sequence-motion" width={width} height={state.relocation ? 380 : 245} aria-label={`复制 ${change?.value ?? ''}：${change?.from ?? ''} → ${change?.to ?? ''}`}>
        <defs><marker id={marker} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" /></marker></defs>
        {copy && <path className="sequence-copy-path" d={path} markerEnd={`url(#${marker})`} />}
        {transfers.filter((item) => item.phase === 'enter' || (item.phase === 'exit' && item.x < 1)).map(({ id, data, x, opacity, phase }) => {
          const px = data.from + (data.to - data.from) * x;
          const py = data.relocating ? 139 + 150 * x : 139 - 200 * x * (1 - x);
          return <g key={id} className="sequence-transfer-value" data-motion-id={id} data-motion-phase={phase}
            transform={`translate(${px} ${py})`} opacity={opacity} aria-hidden="true">
            <rect x="-20" y="-17" width="40" height="34" rx="8" /><text textAnchor="middle" dy="5">{data.value}</text>
          </g>;
        })}
      </svg>}
      {row(state.cells, 110, state.relocation ? 'L.data · 原数组' : 'L.data')}
      {state.relocation && row(state.relocation.cells, 260, `newData · 已复制 ${state.relocation.copied}/${state.size}`, true)}
    </div>
    <div className="array-meta sequence-meta"><strong>n = {state.size}</strong><span>capacity = {state.capacity}</span><span>有效范围 [0, {state.size})</span></div>
    <p className="sequence-explanation" aria-live="polite">{change?.kind === 'copy' ? `把 ${change.value} 从下标 ${change.from} 复制到 ${change.to}；源格的值仍保留。${change.to! > change.from! ? '先搬后面的元素，避免覆盖尚未搬走的数据。' : '让后续元素向左补位。'}` : change?.kind === 'write' ? `所有后续元素已搬好，现在写入 ${change.value}；下一步才更新长度。` : change?.kind === 'length' ? '长度更新完成。n 以外的旧值不属于有效元素。' : state.relocation?.oldFreed ? '旧数组已释放，下一条赋值才让 L.data 指向新数组。' : '一条赋值对应一次复制。观察箭头方向、格内变化和长度，使用“下一步”逐行执行。'}</p>
  </div>;
}
