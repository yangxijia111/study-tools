/**
 * 树 / BST / 堆渲染器。算法快照决定布局，显示坐标由共享动画引擎续接。
 */
import type { HeapState, TreeState } from '../../core/types';
import { useMotionBounds, useMotionItems, type AnimatedMotionItem } from '../engine/motion';

interface Positioned {
  id: string;
  value: number;
  label?: string;
  x: number;
  y: number;
  left: string | null;
  right: string | null;
  index?: number;
}

/** 中序 x + 深度 y 布局。节点身份使用模型 ID，旋转时保留同一个元素。 */
function layoutTree(state: TreeState): Positioned[] {
  const out: Positioned[] = [];
  let column = 0;
  const seen = new Set<string>();
  function walk(id: string | null, depth: number): void {
    if (id === null || seen.has(id)) return;
    seen.add(id);
    const node = state.nodes[id];
    if (node === undefined) return;
    walk(node.left, depth + 1);
    out.push({ id, value: node.value, label: node.label, x: column++, y: depth, left: node.left, right: node.right });
    walk(node.right, depth + 1);
  }
  if (state.forest !== undefined && state.forest.length > 0) {
    for (const root of state.forest) { column += 1; walk(root, 0); }
  } else walk(state.root, 0);
  return out;
}

const NODE_W = 44;
const NODE_H = 32;
const GAP_X = 58;
const GAP_Y = 64;

interface TreeEdge { from: string; to: string }

function MovingEdges({ nodes, edges, highlight }: {
  nodes: AnimatedMotionItem<Positioned>[]; edges: TreeEdge[]; highlight: string[];
}): React.ReactElement {
  const wires = useMotionItems(edges.map((edge) => ({ id: `${edge.from}:${edge.to}`, data: edge, x: 0, y: 0, exitTo: { x: 0, y: 0 } })));
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return <g>{wires.map((wire) => {
    const from = byId.get(wire.data.from);
    const to = byId.get(wire.data.to);
    if (!from || !to) return null;
    const x1 = from.x + NODE_W / 2;
    const y1 = from.y + NODE_H;
    const x2 = to.x + NODE_W / 2;
    const y2 = to.y;
    const midY = (y1 + y2) / 2;
    return <path key={wire.id} data-motion-edge={wire.id} data-from={from.id} data-to={to.id}
      d={`M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`}
      style={{ opacity: Math.min(wire.opacity, from.opacity, to.opacity) }}
      className={highlight.includes(from.id) && highlight.includes(to.id) ? 'tree-edge hl' : 'tree-edge'} />;
  })}</g>;
}

export function TreeView({ state, highlight }: { state: TreeState; highlight: string[] }): React.ReactElement {
  const targets = layoutTree(state);
  const nodes = useMotionItems(targets.map((node) => ({ id: node.id, data: node, x: 28 + node.x * GAP_X - NODE_W / 2, y: 22 + node.y * GAP_Y - NODE_H / 2 })));
  const { width, height } = useMotionBounds(
    Math.max(100, ...targets.map((node) => (node.x + 1) * GAP_X + 40)),
    Math.max(94, ...targets.map((node) => 22 + node.y * GAP_Y + NODE_H / 2 + 36)),
  );
  const visitOrder = state.visitOrder ?? [];
  const edges = targets.flatMap((node) => [node.left, node.right].filter((id): id is string => id !== null).map((id) => ({ from: node.id, to: id })));

  return <div className="tree-view" role="img" aria-label="树可视化">
    <svg width={width} height={height} className="tree-svg">
      <MovingEdges nodes={nodes} edges={edges} highlight={highlight} />
      {nodes.map((node) => {
        const n = node.data;
        const idx = visitOrder.indexOf(n.id);
        const cls = state.nodes[n.id]?.freed ? 'tree-node freed' : highlight.includes(n.id) ? 'tree-node hl' : idx >= 0 ? 'tree-node visited' : 'tree-node';
        return <g key={node.id} transform={`translate(${node.x} ${node.y})`} style={{ opacity: node.opacity }} data-motion-id={node.id} data-motion-phase={node.phase}>
          <rect width={NODE_W} height={NODE_H} rx={7} className={cls} data-id={n.id} />
          <text x={NODE_W / 2} y={NODE_H / 2 + 4} textAnchor="middle" className="tree-node-text">{n.value}</text>
          {n.label !== undefined && n.label !== '' && <text x={NODE_W / 2} y={NODE_H + 13} textAnchor="middle" className="tree-node-label">{n.label}</text>}
          {idx >= 0 && <text x={NODE_W - 2} y={10} textAnchor="end" className="tree-visit-no">{idx + 1}</text>}
        </g>;
      })}
    </svg>
    {(state.visitValues ?? []).length > 0 && <div className="tree-visit-seq">输出：<strong>{(state.visitValues ?? []).join(' ')}</strong></div>}
    {state.frontier !== undefined && state.frontier.length > 0 && <div className="tree-frontier">队列：{state.frontier.map((id) => state.nodes[id]?.value ?? '?').join(' → ')}</div>}
  </div>;
}

export function HeapView({ state, highlight }: { state: HeapState; highlight: string[] }): React.ReactElement {
  const depth = state.order.length === 0 ? 0 : Math.floor(Math.log2(state.order.length)) + 1;
  const layoutWidth = Math.max(2 ** Math.max(0, depth - 1) * GAP_X + 80, 320);
  // order 交换的是元素 ID，因此树和数组均按元素移动，而非在固定槽内替换数字。
  const targets: Positioned[] = state.order.map((id, index) => {
    const level = Math.floor(Math.log2(index + 1));
    const slots = 2 ** level;
    return { id, index, value: state.nodes[id]?.value ?? 0, x: layoutWidth / 2 + ((index - slots + 1.5) / slots - 0.5) * layoutWidth * 0.9 - NODE_W / 2,
      y: 20 + level * GAP_Y - NODE_H / 2, left: state.order[index * 2 + 1] ?? null, right: state.order[index * 2 + 2] ?? null };
  });
  const nodes = useMotionItems(targets.map((node) => ({ id: node.id, data: node, x: node.x, y: node.y })));
  const cells = useMotionItems(targets.map((node) => ({ id: `heap-array:${node.id}`, data: node, x: (node.index ?? 0) * 54 + 4, y: 10, enterFrom: { x: (node.index ?? 0) * 54 + 4, y: 32 } })));
  const edges = targets.flatMap((node) => [node.left, node.right].filter((id): id is string => id !== null).map((id) => ({ from: node.id, to: id })));
  const { width, height } = useMotionBounds(
    Math.max(layoutWidth, ...targets.map((node) => node.x + NODE_W + 20)),
    Math.max(94, depth * GAP_Y + 30),
  );
  const { width: arrayWidth } = useMotionBounds(Math.max(58, state.order.length * 54 + 2), 82);
  return <div className="heap-view" role="img" aria-label="堆可视化">
    <div className="heap-mode-badge">{state.compare === 'max' ? '最大堆' : '最小堆'}</div>
    <svg width={width} height={height}>
      <MovingEdges nodes={nodes} edges={edges} highlight={highlight} />
      {nodes.map((node) => <g key={node.id} transform={`translate(${node.x} ${node.y})`} style={{ opacity: node.opacity }} data-motion-id={node.id} data-motion-phase={node.phase}>
        <rect width={NODE_W} height={NODE_H} rx={7} className={highlight.includes(node.id) ? 'tree-node hl' : 'tree-node'} data-id={node.id} />
        <text x={NODE_W / 2} y={NODE_H / 2 + 4} textAnchor="middle" className="tree-node-text">{node.data.value}</text>
        <text x={-6} y={10} className="tree-visit-no">{node.data.index}</text>
      </g>)}
    </svg>
    <svg className="heap-array-bar" width={arrayWidth} height={82} aria-label="堆数组">
      {cells.map((cell) => <g key={cell.id} transform={`translate(${cell.x} ${cell.y})`} style={{ opacity: cell.opacity }} data-motion-id={cell.id} data-motion-phase={cell.phase}>
        <foreignObject width={52} height={64} overflow="visible"><span className={highlight.includes(cell.data.id) ? 'heap-cell hl' : 'heap-cell'} data-id={cell.data.id}><em>{cell.data.index}</em>{cell.data.value}</span></foreignObject>
      </g>)}
    </svg>
  </div>;
}
