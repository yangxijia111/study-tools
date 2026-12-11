/**
 * 堆渲染器：SVG 完全二叉树（下标 → 层级坐标）+ 底部数组条带。
 * 树展示父子关系（堆性质一目了然），数组条带强调「堆就存在数组里」。
 */
import type { HeapFrame } from '../../../core/step/frame';

const W = 640;
const H = 300;
const R = 17;

/** 完全二叉树布局：第 i 个节点的层与层内位置 → 视口坐标 */
function posOf(i: number): { x: number; y: number } {
  const level = Math.floor(Math.log2(i + 1));
  const posInLevel = i + 1 - 2 ** level;
  const levelCount = 2 ** level;
  const x = ((posInLevel + 0.5) / levelCount) * W;
  const y = 30 + level * 72;
  return { x, y: Math.min(y, H - 24) };
}

export function HeapView({ frame }: { frame: HeapFrame }) {
  const stateOf = (i: number): string => {
    const explicit = frame.states[i];
    if (explicit) return `viz-el--${explicit}`;
    if (frame.spotlight === i) return 'viz-el--special';
    if (frame.comparing && (frame.comparing[0] === i || frame.comparing[1] === i)) return 'viz-el--active';
    if (frame.swapping && (frame.swapping[0] === i || frame.swapping[1] === i)) return 'viz-el--danger';
    return i < frame.size ? 'viz-el--normal' : 'viz-el--muted';
  };
  const inPlay = (i: number): boolean => i < frame.size;

  return (
    <div className="heap-view">
      <div className="structure-caption">{frame.message}</div>
      <svg viewBox={`0 0 ${W} ${H}`} className="heap-svg" role="img" aria-label="堆的完全二叉树视图" preserveAspectRatio="xMidYMid meet">
        {frame.values.map((_, i) => {
          if (i === 0 || !inPlay(i) || !inPlay(Math.floor((i - 1) / 2))) return null;
          const p = Math.floor((i - 1) / 2);
          const a = posOf(p);
          const b = posOf(i);
          return <line key={`e-${i}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={`viz-edge viz-edge--${inPlay(p) ? 'normal' : 'muted'}`} />;
        })}
        {frame.values.map((v, i) => {
          const { x, y } = posOf(i);
          return (
            <g key={`n-${i}`} className={inPlay(i) ? undefined : 'heap-node--out'}>
              <circle cx={x} cy={y} r={R} className={`viz-el ${stateOf(i)}`} />
              <text x={x} y={y + 5} textAnchor="middle" className="tree-node-text">
                {v}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="h-boxes h-boxes--heap" role="table" aria-label="堆的数组存储">
        {frame.values.map((v, i) => (
          <div className="struct-cell" key={i} role="cell">
            <div className={`struct-box ${stateOf(i)}`}>{v}</div>
            <span className="struct-sub">a[{i}]</span>
          </div>
        ))}
      </div>
    </div>
  );
}
