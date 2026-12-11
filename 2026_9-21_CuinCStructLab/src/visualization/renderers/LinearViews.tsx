/**
 * 栈 / 队列渲染器（VISUALIZATION_SPEC §5.3/§5.4）。
 */
import { useContext, useState } from 'react';
import type { QueueState, StackState } from '../../core/types';
import { MotionContext, useMotionItems } from '../engine/motion';

const STACK_ROW = 45;
const QUEUE_ROW = 120;
const CELL_WIDTH = 60;
const CELL_PITCH = 68;
const CELL_Y = 78;

export function StackView({ state, highlight }: { state: StackState; highlight: string[] }): React.ReactElement {
  const frames = useMotionItems(state.frames.map((frame, index) => ({
    id: `${frame.id}:${frame.label}`,
    data: { ...frame, top: index === state.frames.length - 1 },
    x: 12,
    y: (state.frames.length - index - 1) * STACK_ROW + 8,
    enterFrom: { x: 12, y: -56 },
    exitTo: { x: 12, y: -56 },
  })));
  const height = Math.max(60, ...frames.map((frame) => frame.y + 48));

  return (
    <div className="stack-view stack-motion-view" role="img" aria-label="栈可视化">
      <div className="stack-meta">
        {state.capacity !== undefined && (
          <span>
            capacity = {state.capacity}，深度 = {state.frames.length}
          </span>
        )}
        {state.impl === 'linked' && <span>链栈：top 指向栈顶</span>}
        {state.overflow === true && <span className="stack-overflow">⚠ 溢出！</span>}
      </div>
      <div className={`stack-body stack-motion-body${state.overflow === true ? ' overflow' : ''}`} style={{ height }}>
        {frames.length === 0 && (
          <div className="stack-empty">（空栈）top = {state.impl === 'linked' ? 'NULL' : '0'}</div>
        )}
        {frames.map((frame) => {
          const top = frame.data.top;
          const highlighted = highlight.includes(frame.data.id) || (top && highlight.includes('top'));
          return (
            <div key={frame.id}
              className={`stack-frame stack-motion-frame${top ? ' top' : ''}${highlighted ? ' hl' : ''}`}
              data-id={frame.data.id} data-motion-id={frame.data.id} data-motion-phase={frame.phase}
              style={{ transform: `translate(${frame.x}px, ${frame.y}px)`, opacity: frame.opacity }}>
              <span className="sf-label">{frame.data.label}</span>
              {top && <span className="sf-top-mark">← top</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function LinkedQueueView({ state, highlight }: { state: QueueState; highlight: string[] }): React.ReactElement {
  const nodes = state.linkedNodes ?? [];
  const tokens = useMotionItems(nodes.map((node, index) => ({
    id: node.id,
    data: { ...node, last: index === nodes.length - 1 },
    x: 80 + index * QUEUE_ROW,
    y: 26,
    enterFrom: { x: 80 + (index + 1) * QUEUE_ROW, y: 26 },
    exitTo: { x: -36, y: 26 },
  })));
  const rear = useMotionItems(nodes.length === 0 ? [] : [{
    id: 'linked-rear', data: null, x: 80 + (nodes.length - 1) * QUEUE_ROW, y: 86,
  }]);
  const width = Math.max(260, ...tokens.map((node) => node.x + 180));

  return (
    <div className="queue-view linked queue-motion-view" role="img" aria-label="链队列">
      <div className="queue-linked-row queue-motion-row" style={{ width }}>
        <span className="queue-ptr queue-motion-front">front→</span>
        {tokens.length === 0 && <span className="list-null-end queue-motion-empty">NULL（空队列） rear = NULL</span>}
        {tokens.map((node) => (
          <span key={node.id} className="list-node-slot queue-motion-node"
            data-motion-id={node.id} data-motion-phase={node.phase}
            style={{ transform: `translate(${node.x}px, ${node.y}px)`, opacity: node.opacity }}>
            <span className={`list-node${highlight.includes(node.id) ? ' hl' : ''}`} data-id={node.id}>
              <span className="ln-data">{node.data.value}</span>
              <span className="ln-next">•</span>
            </span>
            {node.data.last ? <span className="list-null-end">∅</span> : <span className="list-arrow">→</span>}
          </span>
        ))}
        {rear.map((cursor) => (
          <span key={cursor.id} className="queue-ptr queue-motion-cursor"
            data-motion-id={cursor.id} data-motion-phase={cursor.phase}
            style={{ transform: `translate(${cursor.x}px, ${cursor.y}px)`, opacity: cursor.opacity }}>↑rear</span>
        ))}
      </div>
    </div>
  );
}

/** 将相邻回绕展开为连续下标；倒放时沿原环路反向返回。 */
function nextCursorTrack(previous: number, next: number, capacity: number): number {
  if (capacity <= 1) return next;
  const index = ((previous % capacity) + capacity) % capacity;
  let delta = next - index;
  if (delta > capacity / 2) delta -= capacity;
  if (delta < -capacity / 2) delta += capacity;
  return previous + delta;
}

/** 最后一格与第一格之间沿槽位外侧回绕，不横穿数据行。 */
function cursorPosition(track: number, capacity: number, y: number, offset: number): { x: number; y: number } {
  const index = ((track % capacity) + capacity) % capacity;
  const last = capacity - 1;
  if (index <= last || capacity <= 1) return { x: index * CELL_PITCH, y };
  const progress = index - last;
  const smooth = progress * progress * (3 - 2 * progress);
  return {
    x: last * CELL_PITCH * (1 - smooth) + 28 * Math.sin(progress * Math.PI * 2),
    y: y + offset * Math.sin(progress * Math.PI) ** 2,
  };
}

function CircularQueueView({ state, highlight }: { state: QueueState; highlight: string[] }): React.ReactElement {
  const { durationMs, revision } = useContext(MotionContext);
  const [previous, setPrevious] = useState({
    revision, capacity: state.capacity, front: state.front, rear: state.rear,
    frontTrack: state.front, rearTrack: state.rear,
  });
  const reset = previous.revision !== revision || previous.capacity !== state.capacity || durationMs <= 0;
  const targets = {
    revision, capacity: state.capacity, front: state.front, rear: state.rear,
    frontTrack: reset ? state.front : nextCursorTrack(previous.frontTrack, state.front, state.capacity),
    rearTrack: reset ? state.rear : nextCursorTrack(previous.rearTrack, state.rear, state.capacity),
  };
  if (previous.revision !== revision || previous.capacity !== state.capacity || previous.front !== state.front
    || previous.rear !== state.rear || previous.frontTrack !== targets.frontTrack || previous.rearTrack !== targets.rearTrack) {
    setPrevious(targets);
  }

  const tokens = useMotionItems(state.slots.flatMap((slot, index) => slot === null ? [] : [{
    // 槽位编号会复用；视觉身份同时包含值，换值时保留旧 token 的退出画面。
    id: `${slot.id}:${slot.value}`,
    data: { ...slot, index },
    x: index * CELL_PITCH,
    y: CELL_Y,
    enterFrom: { x: index * CELL_PITCH + 24, y: CELL_Y - 64 },
    exitTo: { x: index * CELL_PITCH - 24, y: CELL_Y - 64 },
  }]));
  const cursors = useMotionItems([
    { id: 'front', data: { name: 'front', y: 52, offset: -42 }, x: targets.frontTrack, y: 0 },
    { id: 'rear', data: { name: 'rear', y: 134, offset: 52 }, x: targets.rearTrack, y: 0 },
  ]);
  const width = Math.max(CELL_WIDTH, state.slots.length * CELL_PITCH - 8);

  return (
    <div className="queue-view circular" role="img" aria-label="循环队列">
      <div className="cqueue-meta">
        <span>
          front = {state.front}，rear = {state.rear}，capacity = {state.capacity}
        </span>
        <span className="cqueue-formula">(rear + 1) % {state.capacity} = {(state.rear + 1) % state.capacity}</span>
        {state.front === state.rear && <span className="cqueue-state empty">空</span>}
        {(state.rear + 1) % state.capacity === state.front && <span className="cqueue-state full">满（留一空位）</span>}
      </div>
      <div className="cqueue-motion-viewport">
        <div className="cqueue-cells cqueue-motion-stage" style={{ width }}>
          {state.slots.map((slot, index) => (
            <div key={index} className="cqueue-cell-wrap cqueue-fixed-slot" data-slot-index={index}
              style={{ transform: `translate(${index * CELL_PITCH}px, ${CELL_Y}px)` }}>
              <div className={`cqueue-cell${slot === null ? ' empty' : ''}`} data-id={`slot${index}`}>
                {slot === null ? '∅' : null}
              </div>
              <div className="cqueue-index">{index}</div>
            </div>
          ))}
          {tokens.map((token) => (
            <div key={token.id} className={`cqueue-cell cqueue-motion-token${highlight.includes(token.data.id) ? ' hl' : ''}`}
              data-id={token.data.id} data-motion-id={token.data.id} data-motion-phase={token.phase} data-motion-kind="token"
              style={{ transform: `translate(${token.x}px, ${token.y}px)`, opacity: token.opacity }}>
              {token.data.value}
            </div>
          ))}
          {cursors.map((cursor) => {
            const position = cursorPosition(cursor.x, state.capacity, cursor.data.y, cursor.data.offset);
            return (
              <span key={cursor.id} className={`cq-cursor cqueue-motion-cursor ${cursor.data.name}`}
                data-motion-id={cursor.id} data-motion-phase={cursor.phase} data-motion-kind="cursor"
                style={{ transform: `translate(${position.x}px, ${position.y}px)`, opacity: cursor.opacity }}>
                {cursor.data.name === 'front' ? 'front↓' : 'rear↑'}
              </span>
            );
          })}
        </div>
      </div>
      <div className="cqueue-ring-hint">⟲ 环形：下标 {state.capacity - 1} 之后回到 0</div>
    </div>
  );
}

export function QueueView({ state, highlight }: { state: QueueState; highlight: string[] }): React.ReactElement {
  return state.impl === 'linked'
    ? <LinkedQueueView state={state} highlight={highlight} />
    : <CircularQueueView state={state} highlight={highlight} />;
}
