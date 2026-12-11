/**
 * 图渲染器（VISUALIZATION_SPEC §5.7）：SVG 节点/边、visited/current/next 三态、frontier 面板。
 * 节点拖动由 LabPage 的图实验室支持（onMove 回调）。
 */
import type { GraphState } from '../../core/types';
import { useMotionBounds, useMotionItems } from '../engine/motion';

export function GraphView({
  state,
  highlight,
  onMoveNode,
}: {
  state: GraphState;
  highlight: string[];
  onMoveNode?: (id: string, x: number, y: number) => void;
}): React.ReactElement {
  const targets = Object.values(state.nodes);
  const minX = Math.min(...targets.map((n) => n.x), 0);
  const minY = Math.min(...targets.map((n) => n.y), 0);
  const normalize = (v: number, min: number): number => v - min + 40;
  const nodes = useMotionItems(targets.map((node) => ({ id: node.id, data: node, x: normalize(node.x, minX), y: normalize(node.y, minY) })));
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const wires = useMotionItems(state.edges.map((edge) => ({ id: `${edge.from}:${edge.to}`, data: edge, x: 0, y: 0, exitTo: { x: 0, y: 0 } })));
  const { width, height } = useMotionBounds(
    Math.max(480, ...targets.map((node) => normalize(node.x, minX) + 40)),
    Math.max(380, ...targets.map((node) => normalize(node.y, minY) + 60)),
  );
  const visited = new Set(state.visited);

  const handleDrag = (id: string, e: React.MouseEvent<SVGCircleElement>): void => {
    if (onMoveNode === undefined) return;
    const svg = (e.currentTarget.ownerSVGElement as SVGSVGElement | null) ?? null;
    if (svg === null) return;
    const move = (ev: MouseEvent): void => {
      const rect = svg.getBoundingClientRect();
      const scale = width / rect.width;
      const x = (ev.clientX - rect.left) * scale + minX - 40;
      const y = (ev.clientY - rect.top) * (height / rect.height) + minY - 40;
      onMoveNode(id, Math.round(x), Math.round(y));
    };
    const up = (): void => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  return (
    <div className="graph-view" role="img" aria-label="图可视化">
      <svg width={Math.min(width, 760)} height={Math.min(height, 460)} viewBox={`0 0 ${width} ${height}`} className="graph-svg">
        {wires.map((wire) => {
          const e = wire.data;
          const from = byId.get(e.from);
          const to = byId.get(e.to);
          if (from === undefined || to === undefined) return null;
          const x1 = from.x;
          const y1 = from.y;
          const x2 = to.x;
          const y2 = to.y;
          const dx = x2 - x1;
          const dy = y2 - y1;
          const len = Math.hypot(dx, dy) || 1;
          const ux = dx / len;
          const uy = dy / len;
          const nodeR = 20;
          const reverseDirected = state.directed && state.edges.some((o) => o.from === e.to && o.to === e.from);
          const curveOffset = reverseDirected ? 20 : 0;
          const nx = -uy;
          const ny = ux;
          const cx = (x1 + x2) / 2 + nx * curveOffset;
          const cy = (y1 + y2) / 2 + ny * curveOffset;
          const sx = x1 + ux * nodeR;
          const sy = y1 + uy * nodeR;
          const tx = cx - x2;
          const ty = cy - y2;
          const tLen = Math.hypot(tx, ty) || 1;
          const endPad = state.directed ? nodeR + 4 : nodeR;
          const ex = x2 + (tx / tLen) * endPad;
          const ey = y2 + (ty / tLen) * endPad;
          const angle = Math.atan2(ey - cy, ex - cx);
          const labelX = 0.25 * sx + 0.5 * cx + 0.25 * ex;
          const labelY = 0.25 * sy + 0.5 * cy + 0.25 * ey - (curveOffset ? 0 : 6);
          const active = highlight.includes(e.from) && highlight.includes(e.to);
          const inMst =
            state.mstEdges?.some(
              ([u, v]) => (e.from === u && e.to === v) || (!state.directed && e.from === v && e.to === u),
            ) ?? false;
          const reverseExists = !state.directed && state.edges.some((o) => o.from === e.to && o.to === e.from);
          const showWeight =
            e.weight !== undefined &&
            (state.showWeights === true || state.edges.some((o) => o.weight !== undefined)) &&
            (state.directed || !reverseExists || e.from < e.to);
          const cls = inMst ? (active ? 'graph-edge mst hl' : 'graph-edge mst') : active ? 'graph-edge hl' : 'graph-edge';
          const d = curveOffset
            ? `M ${sx} ${sy} Q ${cx} ${cy} ${ex} ${ey}`
            : `M ${sx} ${sy} L ${ex} ${ey}`;
          return (
            <g key={wire.id} data-motion-edge={wire.id} data-from={e.from} data-to={e.to} style={{ opacity: Math.min(wire.opacity, from.opacity, to.opacity) }}>
              <path d={d} className={cls} />
              {showWeight && (
                <text x={labelX} y={labelY} textAnchor="middle" dominantBaseline="central" className={inMst ? 'graph-edge-weight on' : 'graph-edge-weight'}>
                  {e.weight}
                </text>
              )}
              {state.directed && (
                <polygon
                  points={`${ex},${ey} ${ex - 10 * Math.cos(angle - 0.38)},${ey - 10 * Math.sin(angle - 0.38)} ${ex - 10 * Math.cos(angle + 0.38)},${ey - 10 * Math.sin(angle + 0.38)}`}
                  className={active ? 'graph-arrow hl' : 'graph-arrow'}
                />
              )}
            </g>
          );
        })}
        {nodes.map((node) => {
          const n = node.data;
          const cls = n.id === state.current ? 'graph-node current' : n.id === state.next ? 'graph-node next' : visited.has(n.id) ? 'graph-node visited' : highlight.includes(n.id) ? 'graph-node hl' : 'graph-node';
          const d = state.dist?.[n.id];
          return (
            <g key={n.id} transform={`translate(${node.x} ${node.y})`} style={{ opacity: node.opacity }} data-motion-id={n.id} data-motion-phase={node.phase}>
              <circle cx={0} cy={0} r={20} className={cls} data-id={n.id} onMouseDown={(e) => handleDrag(n.id, e)} />
              <text x={0} y={4} textAnchor="middle" className="graph-node-text">
                {n.label}
              </text>
              {d !== undefined && (
                <text x={0} y={36} textAnchor="middle" className="graph-dist">
                  {d === null ? '∞' : d}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <div className="graph-legend">
        <span className="lg current">当前</span>
        <span className="lg next">考察中</span>
        <span className="lg visited">已访问</span>
        {state.frontierKind !== null && (
          <span className="graph-frontier">
            {state.frontierKind === 'stack' ? '栈（顶→底）' : '队列（头→尾）'}：
            <strong>{state.frontier.map((id) => state.nodes[id]?.label ?? '?').join(' ') || '空'}</strong>
          </span>
        )}
        {(state.topoOrder?.length ?? 0) > 0 && (
          <span className="graph-frontier">
            拓扑序：<strong>{state.topoOrder!.join(' → ')}</strong>
          </span>
        )}
        {onMoveNode !== undefined && <span className="lg hint">可拖动节点</span>}
      </div>
    </div>
  );
}
