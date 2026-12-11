import { useId, useState, type CSSProperties } from 'react';
import { listEdges as pointerEdges, listLink, type ListEdge as Edge } from '../../core/data-structures/list-links';
import type { ListNodeV, ListState, Step } from '../../core/types';
import { useMotionBounds, useMotionItems } from '../engine/motion';

export interface ListScene { initial: ListState; final: ListState }
interface Point { x: number; y: number }
interface EdgeGeometry { path: string; labelX: number; labelY: number }

const WIDTH = 120;
const HEIGHT = 68;
const GAP = 188;
const START_X = 42;
const ROW1_Y = 74;
const ROW2_Y = 236;
const edgeKey = (edge: Edge): string => `${edge.from}:${edge.field}:${edge.to ?? 'NULL'}`;

function scenePositions(state: ListState, scene?: ListScene): Map<string, Point> {
  const main = state.nodes.filter((n) => !n.floating && !n.freed);
  const positions = new Map(main.map((node, i) => [node.id, { x: START_X + i * GAP, y: ROW1_Y }]));
  const candidates = [...(scene?.final.nodes ?? []), ...state.nodes];
  const final = scene?.final ?? state;
  const lowerUsedX: number[] = [];
  for (const node of candidates) {
    if (positions.has(node.id)) continue;
    const index = final.nodes.findIndex((n) => n.id === node.id);
    const previous = final.nodes.slice(0, Math.max(index, 0)).reverse().find((n) => positions.has(n.id));
    const anchor = previous ? positions.get(previous.id)! : { x: START_X, y: ROW1_Y };
    let x = anchor.x + GAP / 2;
    while (lowerUsedX.some((used) => Math.abs(used - x) < WIDTH + 36)) x += GAP;
    lowerUsedX.push(x);
    positions.set(node.id, { x, y: ROW2_Y });
  }
  return positions;
}

function cubicMidpoint(p0: Point, p1: Point, p2: Point, p3: Point): Point {
  return {
    x: 0.125 * p0.x + 0.375 * p1.x + 0.375 * p2.x + 0.125 * p3.x,
    y: 0.125 * p0.y + 0.375 * p1.y + 0.375 * p2.y + 0.125 * p3.y,
  };
}

function routeEdgeTarget(edge: Edge, positions: Map<string, Point>, forceArch = false): EdgeGeometry {
  const from = positions.get(edge.from)!;
  const forward = edge.field === 'next';
  const target = edge.to === null ? undefined : positions.get(edge.to);

  // Case 1: NULL pointer stub
  if (!target) {
    const start = { x: from.x + (forward ? WIDTH : 0), y: from.y + (forward ? 22 : 46) };
    const end = { x: start.x + (forward ? 30 : -26), y: start.y };
    return {
      path: `M ${start.x} ${start.y} L ${end.x} ${end.y}`,
      labelX: (start.x + end.x) / 2,
      labelY: start.y - 10,
    };
  }

  // Case 2: Same-row links
  if (target.y === from.y) {
    const dist = Math.abs(target.x - from.x);
    const isAdjacentDirection = forward ? (target.x > from.x && dist <= GAP + 4) : (target.x < from.x && dist <= GAP + 4);
    if (isAdjacentDirection && !forceArch) {
      const y = from.y + (forward ? 22 : 46);
      const sx = from.x + (forward ? WIDTH : 0);
      const ex = target.x + (forward ? -3 : WIDTH + 3);
      return {
        path: `M ${sx} ${y} L ${ex} ${y}`,
        labelX: (sx + ex) / 2,
        labelY: y + (forward ? -11 : 14),
      };
    }
    // Same-row bypass / jump arch (e.g., skipping a deleted node): next goes OVER top, prior goes UNDER bottom
    if (forward) {
      const p0 = { x: from.x + WIDTH - 15, y: from.y };
      const p3 = { x: target.x + 18, y: target.y - 3 };
      const archY = from.y - Math.min(62, 42 + Math.max(0, dist - GAP) * 0.06);
      const p1 = { x: p0.x, y: archY };
      const p2 = { x: p3.x, y: archY };
      const mid = cubicMidpoint(p0, p1, p2, p3);
      return {
        path: `M ${p0.x} ${p0.y} C ${p1.x} ${p1.y}, ${p2.x} ${p2.y}, ${p3.x} ${p3.y}`,
        labelX: mid.x,
        labelY: mid.y - 10,
      };
    }
    const p0 = { x: from.x + 15, y: from.y + HEIGHT };
    const p3 = { x: target.x + WIDTH - 18, y: target.y + HEIGHT + 3 };
    const archY = from.y + HEIGHT + Math.min(64, 44 + Math.max(0, dist - GAP) * 0.06);
    const p1 = { x: p0.x, y: archY };
    const p2 = { x: p3.x, y: archY };
    const mid = cubicMidpoint(p0, p1, p2, p3);
    return {
      path: `M ${p0.x} ${p0.y} C ${p1.x} ${p1.y}, ${p2.x} ${p2.y}, ${p3.x} ${p3.y}`,
      labelX: mid.x,
      labelY: mid.y + 13,
    };
  }

  // Case 3: Cross-row links (Row 1 <-> Row 2) with dedicated non-crossing ports & outer/inner lanes
  const fromCenter = from.x + WIDTH / 2;
  const toCenter = target.x + WIDTH / 2;
  const goingDown = target.y > from.y;
  const dy = Math.abs(target.y - from.y) - HEIGHT;
  const pull = Math.max(36, dy * 0.48);

  if (goingDown) {
    // Upper row -> Lower row
    const p0 = { x: from.x + (forward ? WIDTH - 15 : 15), y: from.y + HEIGHT };
    const targetRight = toCenter >= fromCenter;
    const p3 = forward
      ? { x: target.x + (targetRight ? 42 : WIDTH - 42), y: target.y - 3 }
      : { x: target.x + (targetRight ? 42 : WIDTH - 42), y: target.y - 3 };
    const bias = forward ? 14 : -14;
    const p1 = { x: p0.x + bias, y: p0.y + pull };
    const p2 = { x: p3.x + (bias > 0 ? 4 : -4), y: p3.y - pull };
    const mid = cubicMidpoint(p0, p1, p2, p3);
    return {
      path: `M ${p0.x} ${p0.y} C ${p1.x} ${p1.y}, ${p2.x} ${p2.y}, ${p3.x} ${p3.y}`,
      labelX: mid.x,
      labelY: mid.y,
    };
  }

  // Lower row -> Upper row
  const p0 = { x: from.x + (forward ? WIDTH - 15 : 15), y: from.y };
  const targetRight = toCenter >= fromCenter;
  const p3 = forward
    ? { x: target.x + (targetRight ? WIDTH - 36 : 36), y: target.y + HEIGHT + 3 }
    : { x: target.x + (targetRight ? WIDTH - 36 : 36), y: target.y + HEIGHT + 3 };
  const bias = forward ? 14 : -14;
  const p1 = { x: p0.x + bias, y: p0.y - pull };
  const p2 = { x: p3.x + (bias > 0 ? 4 : -4), y: p3.y + pull };
  const mid = cubicMidpoint(p0, p1, p2, p3);
  return {
    path: `M ${p0.x} ${p0.y} C ${p1.x} ${p1.y}, ${p2.x} ${p2.y}, ${p3.x} ${p3.y}`,
    labelX: mid.x,
    labelY: mid.y,
  };
}

function routeEdge(edge: Edge, positions: Map<string, Point>): EdgeGeometry {
  const from = positions.get(edge.from)!;
  const to = edge.to === null ? undefined : positions.get(edge.to);
  const routed = routeEdgeTarget(edge, positions);
  if (!to) return routed;
  const cubic = (geometry: EdgeGeometry): number[] => {
    const values = geometry.path.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)!.map(Number);
    if (values.length !== 4) return values;
    const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = values;
    return [x1, y1, x1 + (x2 - x1) / 3, y1 + (y2 - y1) / 3, x1 + (x2 - x1) * 2 / 3, y1 + (y2 - y1) * 2 / 3, x2, y2];
  };
  const smooth = (value: number): number => { const t = Math.max(0, Math.min(1, value)); return t * t * (3 - 2 * t); };
  const sameRow = new Map(positions);
  sameRow.set(edge.to!, { x: to.x, y: from.y });
  const arch = cubic(routeEdgeTarget(edge, sameRow, true));
  const forward = edge.field === 'next';
  const sx = from.x + (forward ? WIDTH : 0);
  const ex = to.x + (forward ? -3 : WIDTH + 3);
  const y = from.y + (forward ? 22 : 46);
  const line = [sx, y, sx + (ex - sx) / 3, y, sx + (ex - sx) * 2 / 3, y, ex, y];
  const distance = Math.abs(to.x - from.x);
  const signedDistance = forward ? to.x - from.x : from.x - to.x;
  // 相邻直线逐渐抬为跳线拱桥，保留 next 上车道 / prior 下车道。
  const archMix = Math.max(smooth((distance - GAP - 4) / (GAP - 4)), smooth((WIDTH + 24 - signedDistance) / (WIDTH + 24)));
  const row = line.map((value, i) => value + (arch[i]! - value) * archMix);
  const dy = to.y - from.y;
  row[5]! += dy;
  row[7]! += dy;
  // 两端始终由当前节点坐标决定，纵向变化只平滑切换车道和端口。
  const crossMix = smooth(Math.abs(dy) / (ROW2_Y - ROW1_Y));
  const cross = cubic(routed);
  const p = row.map((value, i) => value + (cross[i]! - value) * crossMix);
  const midpoint = cubicMidpoint({ x: p[0]!, y: p[1]! }, { x: p[2]!, y: p[3]! }, { x: p[4]!, y: p[5]! }, { x: p[6]!, y: p[7]! });
  return { path: `M ${p[0]} ${p[1]} C ${p[2]} ${p[3]}, ${p[4]} ${p[5]}, ${p[6]} ${p[7]}`, labelX: midpoint.x, labelY: midpoint.y + (forward ? -10 : 13) * (1 - crossMix) };
}

function logicalOrder(state: ListState): string {
  const result: string[] = [];
  const seen = new Set<string>();
  let current: string | null | undefined = state.pointers.find((p) => p.name === 'head')?.target ?? state.nodes[0]?.id;
  while (current) {
    if (seen.has(current)) { result.push('↻'); return result.join(' → '); }
    seen.add(current);
    const node = state.nodes.find((n) => n.id === current);
    if (!node) { result.push('已释放地址'); return result.join(' → '); }
    result.push(state.sentinel && node.id === state.nodes[0]?.id && node.value === null ? 'head' : String(node.value ?? '?'));
    current = listLink(state, node, 'next');
    if (current === undefined) { result.push('未赋值'); return result.join(' → '); }
  }
  return [...result, 'NULL'].join(' → ');
}

/** 节点按模型 ID 连续移动；逻辑关系只由真实指针域决定。 */
export function PointerListView({ state, highlight, step, scene }: {
  state: ListState; highlight: string[]; step?: Step<ListState> | null; scene?: ListScene;
}): React.ReactElement {
  const marker = `arrow-${useId().replace(/:/g, '')}`;
  const [originalSize, setOriginalSize] = useState(false);
  const targets = scenePositions(state, scene);
  const nodes = useMotionItems(state.nodes.map((node) => ({ id: node.id, data: node, ...(targets.get(node.id) ?? { x: START_X, y: ROW2_Y }) })));
  const positions = new Map(nodes.map((node) => [node.id, { x: node.x, y: node.y }]));
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const edges = pointerEdges(state);
  const wires = useMotionItems(edges.map((edge) => ({ id: edgeKey(edge), data: edge, x: 0, y: 0, exitTo: { x: 0, y: 0 } })));
  const before = step ? pointerEdges(step.beforeState) : edges;
  const afterKeys = new Set(edges.map(edgeKey));
  const beforeKeys = new Set(before.map(edgeKey));
  const removed = before.filter((edge) => !afterKeys.has(edgeKey(edge)));
  const hasChanges = removed.length > 0 || edges.some((edge) => !beforeKeys.has(edgeKey(edge)));
  const scenePoints = [...targets.values(), ...(scene ? [...scenePositions(scene.initial, scene).values(), ...scenePositions(scene.final, scene).values()] : [])];
  const lowerRow = scenePoints.some((p) => p.y > ROW1_Y);
  const hasLowerArch = [...edges, ...removed].some((edge) => {
    if (edge.field !== 'prev' || edge.to === null) return false;
    const a = positions.get(edge.from);
    const b = positions.get(edge.to);
    return a && b && a.y === b.y && Math.abs(b.x - a.x) > GAP + 4;
  });
  const { width, height } = useMotionBounds(
    Math.max(680, ...scenePoints.map((p) => p.x + WIDTH + 58)),
    lowerRow ? 386 : hasLowerArch ? 228 : 194,
  );
  const renderNode = (node: ListNodeV, point: Point, opacity: number, phase: string): React.ReactElement => {
    const leaving = phase === 'exit';
    const isLower = point.y > ROW1_Y;
    const chips = state.pointers.filter((p) => p.target === node.id && !p.name.includes('->'));
    const field = (name: 'next' | 'prev'): React.ReactElement => {
      const target = listLink(state, node, name);
      return <span className={`ln-${name}`} title={`${name} = ${target === undefined ? '未赋值' : target ?? 'NULL'}`}><small>{name === 'prev' ? 'prior' : 'next'}</small>{target === undefined ? '?' : target === null ? '∅' : '•'}</span>;
    };
    return <g key={node.id} transform={`translate(${point.x} ${point.y})`} style={{ opacity }} data-motion-id={node.id} data-motion-phase={phase}>
      <foreignObject x={-24} y={-46} width={WIDTH + 48} height={HEIGHT + 132} overflow="visible">
      <div className={`pointer-node-slot${leaving ? ' node-leaving' : ''}${isLower ? ' is-lower-row' : ''}`} style={{ left: 24, top: 46 }}>
      <div className="ptr-chips">{chips.map((p) => <span className={p.ghost ? 'ptr-chip ghost' : p.dying ? 'ptr-chip dying' : 'ptr-chip'} key={p.name}>{p.name} {isLower ? '↑' : '↓'}</span>)}</div>
      <div className={`list-node pointer-node${highlight.includes(node.id) ? ' hl' : ''}${node.floating ? ' floating' : ''}${leaving ? ' freed' : ''}`} data-id={node.id}>
        {state.doubly && field('prev')}
        <span className="ln-data">{state.sentinel && node.id === state.nodes[0]?.id && node.value === null ? 'head' : node.value ?? '?'}</span>
        {field('next')}
      </div>
      <span className="pointer-node-id">{node.id}{leaving ? ' · 已释放' : node.floating ? ' · 尚未入链 / 已脱链' : ''}</span>
      </div></foreignObject>
    </g>;
  };
  const addedLabels: Array<{ key: string; x: number; y: number; text: string; opacity: number }> = [];
  return <div className="list-view pointer-list-view">
    <div className="pointer-view-toolbar">
      <div className="pointer-legend">
        {state.doubly
          ? <><span className="legend-next">next 正向</span><span className="legend-prev">prior 反向</span></>
          : <span className="legend-existing">现有连接</span>}
        <span className="legend-cut">本步断开</span>
        <span className="legend-new">本步接入</span>
      </div>
      <div className="pointer-view-controls" role="group" aria-label="链表缩放">
        <button type="button" className="btn" aria-pressed={!originalSize} onClick={() => setOriginalSize(false)}>看全图</button>
        <button type="button" className="btn" aria-pressed={originalSize} onClick={() => setOriginalSize(true)}>原始大小</button>
      </div>
    </div>
    <div className="pointer-scene-viewport" data-original-size={originalSize} data-canvas-scroll={originalSize ? '' : undefined}
      tabIndex={originalSize ? 0 : undefined} role="region" aria-label="链表节点和连线">
      <div className={`pointer-scene${hasChanges ? ' has-step-changes' : ''}`} style={{ width, height, '--pointer-scene-width': `${width}px` } as CSSProperties}
        role="img" aria-label={state.doubly ? '双链表逐行指针演示' : '单链表逐行指针演示'}>
      <svg className="pointer-wires" width={width} height={height} aria-label="实际指针连线">
        <defs>{['normal', 'next', 'prev', 'new', 'cut'].map((kind) => <marker key={kind} id={`${marker}-${kind}`} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M 0 1 L 9.5 5 L 0 9 L 2.2 5 z" className={`marker-${kind}`} /></marker>)}</defs>
        {wires.filter((wire) => wire.phase === 'exit' && positions.has(wire.data.from)).map((wire) => {
          const edge = wire.data;
          const geom = routeEdge(edge, positions);
          return <path key={`cut:${wire.id}`} d={geom.path} pathLength="1" className={`pointer-edge edge-removed field-${edge.field}`} style={{ opacity: wire.opacity * (byId.get(edge.from)?.opacity ?? 1) }} data-change="removed" data-from={edge.from} data-to={edge.to ?? 'NULL'} data-field={edge.field} markerEnd={`url(#${marker}-cut)`}><title>本步断开 {edgeKey(edge)}</title></path>;
        })}
        {wires.filter((wire) => wire.phase !== 'exit' && positions.has(wire.data.from)).map((wire) => {
          const edge = wire.data;
          const added = !beforeKeys.has(edgeKey(edge));
          const geom = routeEdge(edge, positions);
          if (added && edge.to !== null) {
            addedLabels.push({ key: edgeKey(edge), x: geom.labelX, y: geom.labelY, text: edge.field === 'prev' ? 'prior' : 'next', opacity: wire.opacity });
          }
          const markerKind = added ? 'new' : state.doubly ? edge.field : 'normal';
            return <path key={edgeKey(edge)} d={geom.path} pathLength="1" style={{ opacity: wire.opacity * Math.min(byId.get(edge.from)?.opacity ?? 1, edge.to === null ? 1 : byId.get(edge.to)?.opacity ?? 1) * (hasChanges && !added ? 0.42 : 1) }} className={`pointer-edge field-${edge.field}${added ? ' edge-added' : ' edge-existing'}`} data-change={added ? 'added' : 'existing'} data-from={edge.from} data-to={edge.to ?? 'NULL'} data-field={edge.field} markerEnd={`url(#${marker}-${markerKind})`}><title>{edgeKey(edge)}</title></path>;
        })}
        {addedLabels.map((item) => (
          <g key={`lbl:${item.key}`} className="pointer-edge-badge" transform={`translate(${item.x}, ${item.y})`} style={{ opacity: item.opacity }} aria-hidden="true">
            <rect x="-18" y="-9" width="36" height="18" rx="9" />
            <text y="3.5" textAnchor="middle">{item.text}</text>
          </g>
        ))}
        {nodes.map((node) => renderNode(node.data, node, node.opacity, node.phase))}
      </svg>
      </div>
    </div>
    <div className="pointer-logical-order"><small>沿 next 读取</small><strong>{logicalOrder(state)}</strong></div>
      <p className="list-note">节点平滑归位，沿箭头判断次序。{state.doubly ? '蓝线为 next（正向），紫线为 prior（反向，对应 C 中的 prev）；本步改动以亮绿/红虚线突出。' : '修改 next 才会改变连接；脱链后仍要单独 free。'}</p>
  </div>;
}
