import { fastClone, type RecordInput, type SimMem, type StepRecorder } from '../recorder';
import type { ListNodeV, ListState } from '../types';

export interface ListEdge { from: string; to: string | null; field: 'next' | 'prev' }
export function listEdges(state: ListState): ListEdge[] {
  return state.nodes.flatMap((node) => {
    if (node.freed) return [];
    return (state.doubly ? ['next', 'prev'] as const : ['next'] as const).flatMap((field) => {
      const target = listLink(state, node, field);
      return target === undefined ? [] : [{ from: node.id, to: target, field }];
    });
  });
}

/** 读取指针域，而不是用画面中相邻的位置冒充指针。旧状态仅在缺少该域时推导。 */
export function listLink(state: ListState, node: ListNodeV, field: 'next' | 'prev'): string | null | undefined {
  if (Object.hasOwn(node, field)) return node[field];
  const chain = state.nodes.filter((n) => !n.floating && !n.freed);
  const index = chain.findIndex((n) => n.id === node.id);
  if (index < 0) return undefined;
  return chain[index + (field === 'next' ? 1 : -1)]?.id ?? null;
}

/** 初始化时一次建立完整链；以后每条赋值只改一个指针域。 */
export function initializeListLinks(state: ListState): void {
  state.nodes.forEach((node, i) => {
    node.next = state.nodes[i + 1]?.id ?? null;
    if (state.doubly) node.prev = state.nodes[i - 1]?.id ?? null;
  });
}

export function syncListMemory(mem: SimMem, state: ListState): void {
  const address = (target: string | null | undefined): string => target === undefined ? '未赋值' : target === null ? 'NULL' : mem.addrOf(target) ?? '悬垂地址';
  for (const node of state.nodes) {
    if (node.freed) continue;
    const data = node.value === null ? '-' : String(node.value);
    const prev = state.doubly ? `prev=${address(listLink(state, node, 'prev'))}, ` : '';
    mem.setObjectValue(node.id, `data=${data}, ${prev}next=${address(listLink(state, node, 'next'))}`);
  }
}

/** 内存和连线使用同一份赋值后的状态；不让内存面板落后一条语句。 */
export function recordListStep(rec: StepRecorder<ListState>, mem: SimMem, input: RecordInput<ListState>): void {
  const preview = fastClone(rec.state);
  input.mutate?.(preview);
  syncListMemory(mem, preview);
  rec.record({ ...input, memory: mem.snapshot() });
}
