/**
 * 串匹配（BF/KMP）与哈希表渲染器。
 * 串：主串/模式串按当前对齐位置逐字符着色；KMP 附 next 表。
 * 哈希：拉链法显示桶 + 链；线性探测显示槽位占用与探测位置。
 */
import type { CSSProperties } from 'react';
import type { HashBucketV, HashState, StringState } from '../../core/types';
import { useMotionItems } from '../engine/motion';

const STRING_CELL_WIDTH = 30;
const STRING_CELL_HEIGHT = 36;
const STRING_CELL_PITCH = STRING_CELL_WIDTH + 4;
const HASH_TOKEN_PITCH = 28;

function stringCellStyle(index: number): CSSProperties {
  return {
    position: 'absolute',
    left: index * STRING_CELL_PITCH,
    top: 0,
    width: STRING_CELL_WIDTH,
    height: STRING_CELL_HEIGHT,
    boxSizing: 'border-box',
  };
}

function phaseText(state: StringState): string {
  if (state.phase === 'found') return `匹配成功：位置 ${state.foundAt ?? 0}`;
  if (state.phase === 'mismatch') return `失配：i=${state.textIndex}，j=${state.patternIndex}`;
  if (state.phase === 'compare') return `比较中：i=${state.textIndex}，j=${state.patternIndex}`;
  return `已匹配 ${state.matched} 个字符`;
}

export function StringView({ state }: { state: StringState; highlight: string[] }): React.ReactElement {
  const start = state.foundAt ?? Math.max(state.textIndex - state.patternIndex, 0);
  const found = state.foundAt !== null;
  const matchedEnd = start + Math.min(state.matched, state.pattern.length);
  const current = state.phase === 'compare' || state.phase === 'mismatch' ? state.textIndex : null;
  const text = Array.from(state.text);
  const pattern = Array.from(state.pattern);
  // 两行共用真实格距，并为模式移动预留画布，避免空白格增删撑动布局。
  const trackStyle: CSSProperties = {
    position: 'relative',
    display: 'block',
    flexShrink: 0,
    width: Math.max(1, text.length + pattern.length) * STRING_CELL_PITCH - 4,
    height: STRING_CELL_HEIGHT,
  };
  const patternMotion = useMotionItems([{
    id: 'string-pattern',
    data: null,
    x: Math.min(start, text.length) * STRING_CELL_PITCH,
    y: 0,
  }]);

  return (
    <div className="string-view" role="img" aria-label="串模式匹配可视化">
      <div className="string-toolbar">
        <span className="string-algo">{state.algorithm}</span>
        <span className={found ? 'string-phase found' : state.phase === 'mismatch' ? 'string-phase bad' : 'string-phase'}>
          {phaseText(state)}
        </span>
      </div>

      <div className="string-board">
        <div className="string-row">
          <span className="string-label">主串</span>
          <div className="string-cells" style={trackStyle}>
            {text.map((ch, i) => {
              const isMatched = i >= start && i < matchedEnd;
              const cls =
                i === current
                  ? state.phase === 'mismatch'
                    ? 'string-cell mismatch'
                    : 'string-cell current'
                  : found && i >= start && i < start + state.pattern.length
                    ? 'string-cell found'
                    : isMatched
                      ? 'string-cell matched'
                      : 'string-cell';
              return (
                <span key={i} className={cls} style={stringCellStyle(i)}>
                  <em>{i}</em>
                  {ch}
                </span>
              );
            })}
          </div>
        </div>
        <div className="string-row">
          <span className="string-label">模式</span>
          <div className="string-cells" style={trackStyle}>
            {patternMotion.map((item) => (
              <div
                key={item.id}
                className="string-pattern-motion"
                data-motion-id={item.id}
                data-motion-phase={item.phase}
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  width: Math.max(1, pattern.length) * STRING_CELL_PITCH - 4,
                  height: STRING_CELL_HEIGHT,
                  transform: `translate3d(${item.x}px, ${item.y}px, 0)`,
                  opacity: item.opacity,
                }}
              >
                {pattern.map((ch, i) => (
                  <span
                    key={i}
                    style={stringCellStyle(i)}
                    className={
                      i === state.patternIndex && (state.phase === 'compare' || state.phase === 'mismatch')
                        ? 'string-cell pattern-current'
                        : i < state.matched
                          ? 'string-cell pattern-matched'
                          : 'string-cell pattern'
                    }
                  >
                    <em>{i}</em>
                    {ch}
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>

      {state.algorithm === 'KMP' && state.next.length > 0 && (
        <div className="string-next">
          <span className="string-next-label">next</span>
          <div className="string-next-cells">
            {state.next.map((v, i) => (
              <span key={i} className={i === state.patternIndex ? 'string-next-cell on' : 'string-next-cell'}>
                <em>{state.pattern[i]}</em>
                {v}
              </span>
            ))}
          </div>
        </div>
      )}
      <p className="string-hint">
        {state.algorithm === 'KMP'
          ? 'KMP：失配时 i 不回退，j = next[j]；主串只前进，总时间 O(n+m)。'
          : 'BF：失配时 i 回到 i-j+1，模式串从头再来；最坏 O(n×m)。'}
      </p>
    </div>
  );
}

function HashSlot({ bucket, mode }: { bucket: HashBucketV; mode: HashState['mode'] }): React.ReactElement {
  const occurrences = new Map<number, number>();
  const tokens = useMotionItems(bucket.keys.map((key, index) => {
    const occurrence = occurrences.get(key) ?? 0;
    occurrences.set(key, occurrence + 1);
    return {
      id: `${bucket.id}:key:${key}:${occurrence}`,
      data: { key, hasNext: mode === 'chaining' && index < bucket.keys.length - 1 },
      x: 0,
      y: index * HASH_TOKEN_PITCH,
      enterFrom: { x: 0, y: index * HASH_TOKEN_PITCH - 22 },
      exitTo: { x: 0, y: index * HASH_TOKEN_PITCH - 22 },
    };
  }));

  return (
    <div
      className="hash-slot hash-slot-motion"
      style={{
        position: 'relative',
        display: 'block',
        width: '100%',
        height: mode === 'chaining' ? 120 : 30,
        overflowX: 'hidden',
        overflowY: 'auto',
        scrollbarGutter: mode === 'chaining' ? 'stable both-edges' : undefined,
      }}
    >
      <span
        className="hash-empty"
        aria-hidden={tokens.length > 0}
        style={{
          position: 'absolute',
          inset: '0 0 auto',
          height: HASH_TOKEN_PITCH,
          textAlign: 'center',
          lineHeight: `${HASH_TOKEN_PITCH}px`,
          visibility: tokens.length === 0 ? 'visible' : 'hidden',
        }}
      >∅</span>
      {tokens.map((item) => (
        <span
          key={item.id}
          className="hash-key"
          data-motion-id={item.id}
          data-motion-phase={item.phase}
          aria-hidden={item.phase === 'exit'}
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: '100%',
            height: HASH_TOKEN_PITCH,
            justifyContent: 'center',
            whiteSpace: 'nowrap',
            transform: `translate3d(${item.x}px, ${item.y}px, 0)`,
            opacity: item.opacity,
          }}
        >
          {item.data.key}
          {item.data.hasNext && <i className="hash-arrow">→</i>}
        </span>
      ))}
    </div>
  );
}

export function HashView({ state }: { state: HashState; highlight: string[] }): React.ReactElement {
  const alpha = state.tableSize === 0 ? 0 : state.count / state.tableSize;
  return (
    <div className="hash-view" role="img" aria-label="哈希表可视化">
      <div className="hash-toolbar">
        <span className="hash-mode">{state.mode === 'chaining' ? '拉链法' : '线性探测'}</span>
        <span className="hash-stat">
          表长 {state.tableSize} · 元素 {state.count} · 装填因子 α = {alpha.toFixed(2)}
        </span>
        <span className="hash-found" style={{ visibility: state.foundKey !== null ? 'visible' : 'hidden' }}>
          {state.foundKey !== null ? `命中 key=${state.foundKey}` : '\u00a0'}
        </span>
      </div>
      <div className={state.mode === 'chaining' ? 'hash-buckets chaining' : 'hash-buckets linear'}>
        {state.buckets.map((bucket, i) => {
          const current = state.currentBucket === i;
          const foundHere = state.foundKey !== null && bucket.keys.includes(state.foundKey);
          return (
            <div
              key={bucket.id}
              className={current ? 'hash-bucket current' : foundHere ? 'hash-bucket found' : 'hash-bucket'}
              style={{ width: 96, flex: '0 0 96px', boxSizing: 'border-box' }}
            >
              <span className="hash-index">{i}</span>
              <HashSlot bucket={bucket} mode={state.mode} />
              <span
                className={bucket.flag === 'collision' ? 'hash-flag bad' : bucket.flag === 'found' ? 'hash-flag ok' : 'hash-flag'}
                style={{ height: 14, lineHeight: '14px' }}
              >
                {bucket.flag === 'collision' ? '冲突' : bucket.flag === 'probing' ? '探测' : bucket.flag === 'found' ? '命中' : '\u00a0'}
              </span>
            </div>
          );
        })}
      </div>
      <p className="string-hint">
        {state.mode === 'chaining'
          ? '拉链法：同义词挂在同一个桶的链表里；装填因子可以大于 1。查找 = 求余 + 遍历短链。'
          : '线性探测：冲突就往后找空槽（下标 +1 取模）；删除需用删除标记，不能直接清空，否则会截断探测链。'}
      </p>
    </div>
  );
}
