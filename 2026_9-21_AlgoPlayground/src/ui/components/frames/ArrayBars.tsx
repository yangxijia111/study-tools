/**
 * 数组柱状图渲染器（排序/搜索共用）。
 * 颜色由元素语义状态决定（见 VISUALIZATION_SPEC §2），数值/下标在规模允许时显示。
 */
import { memo, useLayoutEffect, useRef } from 'react';
import type { ArrayFrame, ElementState } from '../../../core/step/frame';

const VIEW_W = 1000;
const CHART_H = 380;
const AXIS_H = 64;

function stateFor(frame: ArrayFrame, i: number): ElementState {
  if (frame.found === i) return 'success';
  if (frame.swapping.includes(i)) return 'danger';
  if (frame.comparing.includes(i)) return 'active';
  if (frame.pivot === i) return 'special';
  if (frame.sorted.includes(i)) return 'success';
  if (frame.range && (i < frame.range[0] || i > frame.range[1])) return 'muted';
  return 'normal';
}

interface ArrayBarsProps {
  frame: ArrayFrame;
  initial?: ArrayFrame;
  previous?: ArrayFrame;
  motionMs?: number;
}

export const ArrayBars = memo(function ArrayBars({ frame, initial, previous, motionMs = 0 }: ArrayBarsProps) {
  const { values } = frame;
  const n = values.length;
  const slotW = VIEW_W / Math.max(1, n);
  const svgRef = useRef<SVGSVGElement>(null);
  const visibleFrame = useRef<ArrayFrame | undefined>(undefined);

  useLayoutEffect(() => {
    const prior = visibleFrame.current;
    visibleFrame.current = frame;
    if (!motionMs || !previous || prior !== previous || frame.swapping.length !== 2) return;

    const [left, right] = [...frame.swapping].sort((a, b) => a - b);
    // 插入排序的写入也会标记两个位置，只有确实对调的两项才沿水平方向交换。
    if (left === right || left < 0 || right >= n || previous.values.length !== n ||
      previous.values[left] === previous.values[right] ||
      !values.every((value, index) => value === previous.values[index === left ? right : index === right ? left : index])) return;

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (reduced?.matches) return;
    const animations = ([[left, right], [right, left]] as const).map(([from, to]) => {
      const bar = svgRef.current?.querySelector<SVGGElement>(`[data-array-bar="${to}"]`);
      const delta = (from - to) * slotW;
      return bar?.animate?.([
        { transform: `translateX(${delta}px)` },
        { transform: `translate(${delta / 2}px, ${from === left ? -9 : 9}px)` },
        { transform: 'translateX(0px)' },
      ], { duration: motionMs, easing: 'cubic-bezier(.2,.72,.25,1)' });
    });
    const cancel = () => animations.forEach(animation => animation?.cancel());
    const visibilityChanged = () => {
      if (document.hidden || document.documentElement.dataset.suiteActive === 'false') cancel();
    };
    reduced?.addEventListener('change', cancel);
    document.addEventListener('visibilitychange', visibilityChanged);
    window.addEventListener('study-visibility-change', visibilityChanged);
    return () => {
      cancel();
      reduced?.removeEventListener('change', cancel);
      document.removeEventListener('visibilitychange', visibilityChanged);
      window.removeEventListener('study-visibility-change', visibilityChanged);
    };
  }, [frame, motionMs, n, previous, slotW, values]);

  if (n === 0) {
    return <div className="viz-empty">数组为空</div>;
  }

  let min = Infinity;
  let max = -Infinity;
  // 排序中间态可能暂时写掉最大或最小值，始终用本次输入的比例尺。
  for (const v of initial?.values.length ? initial.values : values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const span = max - min || 1;
  const barW = slotW * 0.72;
  const showValue = n <= 30;
  const showIndex = n <= 40;

  // 指针按下标分组，便于同行显示
  const pointerEntries = Object.entries(frame.pointers);
  const pointersByIndex = new Map<number, string[]>();
  for (const [name, idx] of pointerEntries) {
    const list = pointersByIndex.get(idx) ?? [];
    list.push(name);
    pointersByIndex.set(idx, list);
  }

  return (
    <div className="array-bars">
      {(frame.target !== null || frame.note) && (
        <div className="viz-caption">
          {frame.target !== null && <span className="viz-chip">目标值：{frame.target}</span>}
          {frame.note && <span className="viz-chip viz-chip--note">{frame.note}</span>}
        </div>
      )}
      <svg
        ref={svgRef}
        viewBox={`0 0 ${VIEW_W} ${CHART_H + AXIS_H}`}
        className="array-svg"
        role="img"
        aria-label={`数组可视化，共 ${n} 个元素`}
        preserveAspectRatio="xMidYMid meet"
      >
        {values.map((v, i) => {
          const h = 26 + ((v - min) / span) * (CHART_H - 50);
          const x = i * slotW + (slotW - barW) / 2;
          const y = CHART_H - h;
          const st = stateFor(frame, i);
          const cx = i * slotW + slotW / 2;
          return (
            <g key={i}>
              <g data-array-bar={i}>
                <rect
                  className={`viz-el viz-el--${st}`}
                  x={x}
                  y={y}
                  width={barW}
                  height={h}
                  rx={Math.min(4, barW / 4)}
                />
                {showValue && (
                  <text x={cx} y={y - 7} textAnchor="middle" className="viz-text">
                    {v}
                  </text>
                )}
              </g>
              {showIndex && (
                <text x={cx} y={CHART_H + 18} textAnchor="middle" className="viz-text viz-text--dim">
                  {i}
                </text>
              )}
            </g>
          );
        })}
        {[...pointersByIndex.entries()].map(([idx, names]) => {
          // 越界游标钳制到画布内并标注实际下标：如二分查找目标大于全部元素时 lo=n、
          // 插入排序移位时 j=-1——不钳制会被 SVG 裁剪，「正在解说」的指针从图上静默消失；
          // 钳制的指针错开一行，避免与相邻槽位的指针叠印
          const rawCx = idx * slotW + slotW / 2;
          const outOfRange = rawCx < slotW / 2 || rawCx > VIEW_W - slotW / 2;
          const cx = Math.min(Math.max(rawCx, slotW / 2), VIEW_W - slotW / 2);
          return (
            <text
              key={idx}
              x={cx}
              y={CHART_H + 42 + (outOfRange ? 16 : 0)}
              textAnchor="middle"
              className="viz-pointer"
            >
              {names.join('·')}
              {outOfRange ? `=${idx}` : ''}
            </text>
          );
        })}
      </svg>
    </div>
  );
});
