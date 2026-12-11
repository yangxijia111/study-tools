/**
 * 进阶实验室：树 / BST / AVL / 堆 / 图 / 串匹配 / 哈夫曼 / 哈希（P6 + 教材扩展）。
 */
import type { GraphState, HashState, HeapState, StringState, TreeState } from '../core/types';
import type { GraphEdgeInput } from '../core/data-structures/graph';
import { treeFromArray, treeLevelOrder, treeTraverse } from '../core/data-structures/tree';
import { bstDelete, bstFrom, bstInsert, bstSearch, emptyBST } from '../core/data-structures/bst';
import { heapDeleteTop, heapInsert, heapify, heapifyPure } from '../core/data-structures/heap';
import {
  graphAddEdge,
  graphAddNode,
  graphBFS,
  graphDFS,
  graphFrom,
  graphMoveNode,
  graphRemoveNode,
} from '../core/data-structures/graph';
import { avlFrom, avlInsertSteps, emptyAvl } from '../core/algorithms/avl';
import { huffmanDirect, huffmanSteps } from '../core/algorithms/huffman';
import type { HuffSymbol } from '../core/algorithms/huffman';
import { bfSearchSteps, buildNext, kmpSearchSteps } from '../core/algorithms/kmp';
import {
  hashChainingInsertSteps,
  hashChainingSearchSteps,
  hashFrom,
  hashLinearInsertSteps,
  hashLinearSearchSteps,
} from '../core/algorithms/hash';
import { dijkstraSteps, floydSteps, kruskalSteps, primSteps, topoSteps } from '../core/algorithms/graph-algorithms';
import { opCode as opCodeBase, parseNumbers } from './labs';
import type { LabDef, LabOpDef } from './labs';

function finalOf<S>(outcome: { steps: Array<{ afterState: S }> }, fallback: S): S {
  const last = outcome.steps[outcome.steps.length - 1];
  return last === undefined ? fallback : last.afterState;
}

function num(params: Record<string, string>, key: string, def = 0): number {
  const v = Number(params[key]);
  return Number.isFinite(v) ? v : def;
}

/* ============ 树 ============ */

/** "8 3 10 1 6 null null" → 层序数组 */
function parseLevelOrder(text: string): Array<number | null> {
  return text
    .split(/[\s,]+/)
    .filter((t) => t.length > 0)
    .map((t) => (t === 'null' || t === 'n' ? null : Number(t)))
    .map((v) => (v !== null && Number.isFinite(v) ? v : null));
}

const TREE_LAB: LabDef<TreeState> = {
  id: 'tree',
  name: '二叉树',
  desc: '层序输入（null 为空位）。遍历时右侧显示递归调用栈。',
  initPlaceholder: '8 3 10 1 6',
  parseInit: (text) => treeFromArray(parseLevelOrder(text)),
  ops: [
    {
      id: 'tree-traverse',
      name: '遍历（先/中/后序 + 调用栈）',
      desc: 'preorder / inorder / postorder',
      params: [{ key: 'order', label: 'order（pre/in/post）', kind: 'text', default: 'pre' }],
      codeId: 'tree',
      run: (state, p) => {
        const s = state ?? treeFromArray([8, 3, 10, 1, 6]);
        const order = p.order === 'in' ? 'inorder' : p.order === 'post' ? 'postorder' : 'preorder';
        const out = treeTraverse(s, order);
        return { steps: out.steps, state: finalOf(out, s), ok: true };
      },
    },
    {
      id: 'tree-level',
      name: '层序遍历（队列）',
      desc: '',
      params: [],
      codeId: 'tree',
      run: (state) => {
        const s = state ?? treeFromArray([8, 3, 10, 1, 6]);
        const out = treeLevelOrder(s);
        return { steps: out.steps, state: finalOf(out, s), ok: true };
      },
    },
  ],
};

/* ============ BST ============ */

const BST_LAB: LabDef<TreeState> = {
  id: 'bst',
  name: 'BST',
  desc: '按插入顺序建树。删除演示三情形（叶/单子/双子用中序前驱）。',
  initPlaceholder: '8 3 10 1 6 14 4 7 13',
  parseInit: (text) => finalOf(bstFrom(parseNumbers(text)), emptyBST()),
  ops: [
    {
      id: 'bst-insert',
      name: '插入 insert(value)',
      desc: '小于往左大于往右',
      params: [{ key: 'value', label: '值', kind: 'number', default: '5' }],
      codeId: 'bst',
      run: (state, p) => {
        const out = bstInsert(state ?? emptyBST(), num(p, 'value'));
        return { steps: out.steps, state: finalOf(out, state ?? emptyBST()), ok: out.ok };
      },
    },
    {
      id: 'bst-search',
      name: '查找 search(value)',
      desc: '每步排除一棵子树',
      params: [{ key: 'value', label: '值', kind: 'number', default: '6' }],
      codeId: 'bst',
      run: (state, p) => {
        const out = bstSearch(state ?? emptyBST(), num(p, 'value'));
        return { steps: out.steps, state: finalOf(out, state ?? emptyBST()), ok: true };
      },
    },
    {
      id: 'bst-delete-leaf',
      name: '删除情形一：叶节点（如 4）',
      desc: '',
      params: [{ key: 'value', label: '要删的值', kind: 'number', default: '4' }],
      codeId: 'bst',
      run: (state, p) => {
        const out = bstDelete(state ?? finalOf(bstFrom([8, 3, 10, 1, 6, 14, 4, 7, 13]), emptyBST()), num(p, 'value'));
        return { steps: out.steps, state: finalOf(out, state ?? emptyBST()), ok: out.ok };
      },
    },
    {
      id: 'bst-delete-one-child',
      name: '删除情形二：单孩子（建 8 3 10 1 后删 3）',
      desc: '孩子顶替',
      params: [{ key: 'value', label: '要删的值', kind: 'number', default: '3' }],
      codeId: 'bst',
      run: (state, p) => {
        const s = state ?? finalOf(bstFrom([8, 3, 10, 1]), emptyBST());
        const out = bstDelete(s, num(p, 'value'));
        return { steps: out.steps, state: finalOf(out, s), ok: out.ok };
      },
    },
    {
      id: 'bst-delete-two-children',
      name: '删除情形三：双子节点（如删 8）',
      desc: '中序前驱顶值',
      params: [{ key: 'value', label: '要删的值', kind: 'number', default: '8' }],
      codeId: 'bst',
      run: (state, p) => {
        const out = bstDelete(state ?? finalOf(bstFrom([8, 3, 10, 1, 6, 14, 4, 7, 13]), emptyBST()), num(p, 'value'));
        return { steps: out.steps, state: finalOf(out, state ?? emptyBST()), ok: out.ok };
      },
    },
  ],
};

/* ============ 堆 ============ */

const HEAP_LAB: LabDef<HeapState> = {
  id: 'heap',
  name: '堆',
  desc: '数组存储的完全二叉树。树 + 数组双视图。',
  initPlaceholder: '4 10 3 5 1',
  parseInit: (text) => heapifyPure(parseNumbers(text), 'max'),
  ops: [
    {
      id: 'heap-insert',
      name: '插入 insert(value)（上滤）',
      desc: '',
      params: [{ key: 'value', label: '值', kind: 'number', default: '9' }],
      codeId: 'heap',
      run: (state, p) => {
        const out = heapInsert(state ?? heapifyPure([], 'max'), num(p, 'value'));
        return { steps: out.steps, state: finalOf(out, state ?? heapifyPure([], 'max')), ok: out.ok };
      },
    },
    {
      id: 'heap-delete',
      name: '删除堆顶（下滤）',
      desc: '',
      params: [],
      codeId: 'heap',
      run: (state) => {
        const out = heapDeleteTop(state ?? heapifyPure([1], 'max'));
        return { steps: out.steps, state: finalOf(out, state ?? heapifyPure([1], 'max')), ok: out.ok };
      },
    },
    {
      id: 'heap-heapify',
      name: 'Floyd 建堆 O(n)',
      desc: '从最后一个非叶节点倒序下滤',
      params: [{ key: 'data', label: '数组', kind: 'text', default: '4 10 3 5 1' }],
      codeId: 'heap',
      run: (_state, p) => {
        const arr = parseNumbers(p.data !== undefined && p.data.trim() !== '' ? p.data : '4 10 3 5 1');
        const out = heapify(arr, 'max');
        return { steps: out.steps, state: finalOf(out, heapifyPure(arr, 'max')), ok: true };
      },
    },
  ],
};

/* ============ 图 ============ */

/** "A B C;A-B:2 B->C:3" → labels + edges（无权重默认 1，由算法层补） */
function parseGraph(text: string): { labels: string[]; edges: GraphEdgeInput[] } {
  const [nodePart, edgePart] = text.split(';');
  const labels = (nodePart ?? '')
    .split(/[\s,]+/)
    .filter((t) => t.length > 0);
  const edges: GraphEdgeInput[] = [];
  for (const pair of (edgePart ?? '').split(/\s+/)) {
    const m = pair.match(/^(\w+)(?:->|-)(\w+)(?::(\d+))?$/);
    if (m !== null && labels.includes(m[1]!) && labels.includes(m[2]!)) {
      edges.push(m[3] !== undefined ? [m[1]!, m[2]!, Number(m[3])] : [m[1]!, m[2]!]);
    }
  }
  return { labels, edges };
}

function emptyGraphState(directed = false): GraphState {
  return {
    kind: 'graph',
    nodes: {},
    edges: [],
    directed,
    representation: 'matrix',
    visited: [],
    current: null,
    next: null,
    frontier: [],
    frontierKind: null,
    seq: 1,
  };
}

const GRAPH_LAB: LabDef<GraphState> = {
  id: 'graph',
  name: '图（无向 / 带权）',
  desc: '格式：顶点 ; 边（如 A B C;A-B:2 B-C:3；省略 :权 默认 1）。DFS 显示栈，BFS 显示队列；Prim/Kruskal/Dijkstra 显示生成树与距离。',
  initPlaceholder: 'A B C D E;A-B:2 A-C:3 B-D:4 C-D:1 D-E:5 B-E:6',
  parseInit: (text) => {
    const { labels, edges } = parseGraph(text);
    if (labels.length === 0) return emptyGraphState();
    return finalOf(graphFrom(labels, edges), emptyGraphState());
  },
  ops: [
    {
      id: 'graph-dfs',
      name: 'DFS 深度优先',
      desc: '递归栈',
      params: [{ key: 'start', label: '起点', kind: 'text', default: 'A' }],
      codeId: 'graph',
      run: (state, p) => {
        const s = state ?? emptyGraphState();
        const start = p.start !== undefined && p.start.trim() !== '' ? p.start.trim() : Object.keys(s.nodes)[0] ?? 'A';
        const out = graphDFS(s, start);
        return { steps: out.steps, state: finalOf(out, s), ok: true };
      },
    },
    {
      id: 'graph-bfs',
      name: 'BFS 广度优先',
      desc: '队列',
      params: [{ key: 'start', label: '起点', kind: 'text', default: 'A' }],
      codeId: 'graph',
      run: (state, p) => {
        const s = state ?? emptyGraphState();
        const start = p.start !== undefined && p.start.trim() !== '' ? p.start.trim() : Object.keys(s.nodes)[0] ?? 'A';
        const out = graphBFS(s, start);
        return { steps: out.steps, state: finalOf(out, s), ok: true };
      },
    },
    {
      id: 'graph-prim',
      name: 'Prim 最小生成树',
      desc: '从起点不断拉最近的顶点进树',
      params: [{ key: 'start', label: '起点', kind: 'text', default: 'A' }],
      codeId: 'ch11-mst',
      run: (state, p) => {
        const s = state ?? emptyGraphState();
        const start = p.start !== undefined && p.start.trim() !== '' ? p.start.trim() : Object.keys(s.nodes)[0] ?? 'A';
        const out = primSteps(s, start);
        return { steps: out.steps, state: finalOf(out, s), ok: out.ok };
      },
    },
    {
      id: 'graph-kruskal',
      name: 'Kruskal 最小生成树',
      desc: '按权值加边 + 并查集判环',
      params: [],
      codeId: 'ch11-mst',
      run: (state) => {
        const s = state ?? emptyGraphState();
        const out = kruskalSteps(s);
        return { steps: out.steps, state: finalOf(out, s), ok: out.ok };
      },
    },
    {
      id: 'graph-dijkstra',
      name: 'Dijkstra 单源最短路',
      desc: '非负权值，贪心逐点确定',
      params: [{ key: 'start', label: '起点', kind: 'text', default: 'A' }],
      codeId: 'ch11-shortest',
      run: (state, p) => {
        const s = state ?? emptyGraphState();
        const start = p.start !== undefined && p.start.trim() !== '' ? p.start.trim() : Object.keys(s.nodes)[0] ?? 'A';
        const out = dijkstraSteps(s, start);
        return { steps: out.steps, state: finalOf(out, s), ok: out.ok };
      },
    },
    {
      id: 'graph-floyd',
      name: 'Floyd 多源最短路',
      desc: '三重循环，逐个放开中转点',
      params: [],
      codeId: 'ch11-shortest',
      run: (state) => {
        const s = state ?? emptyGraphState();
        const out = floydSteps(s);
        return { steps: out.steps, state: finalOf(out, s), ok: out.ok };
      },
    },
    {
      id: 'graph-edit',
      name: '添加节点',
      desc: '',
      params: [{ key: 'label', label: '标签', kind: 'text', default: 'F' }],
      codeId: 'graph',
      run: (state, p) => {
        const s = state ?? emptyGraphState();
        const label = p.label?.trim() !== '' && p.label !== undefined ? p.label.trim() : 'F';
        const out = graphAddNode(s, label);
        return { steps: out.steps, state: finalOf(out, s), ok: out.ok };
      },
    },
    {
      id: 'graph-remove-node',
      name: '删除节点（级联删边）',
      desc: '',
      params: [{ key: 'label', label: '标签', kind: 'text', default: 'A' }],
      codeId: 'graph',
      run: (state, p) => {
        const s = state ?? emptyGraphState();
        const label = p.label !== undefined && p.label.trim() !== '' ? p.label.trim() : Object.keys(s.nodes)[0] ?? 'A';
        const out = graphRemoveNode(s, label);
        return { steps: out.steps, state: finalOf(out, s), ok: out.ok };
      },
    },
    {
      id: 'graph-add-edge',
      name: '添加边 u-v',
      desc: '省略权值默认为 1',
      params: [
        { key: 'u', label: 'u', kind: 'text', default: 'A' },
        { key: 'v', label: 'v', kind: 'text', default: 'E' },
      ],
      codeId: 'graph',
      run: (state, p) => {
        const s = state ?? emptyGraphState();
        const u = p.u?.trim() ?? 'A';
        const v = p.v?.trim() ?? 'E';
        const out = graphAddEdge(s, u, v);
        return { steps: out.steps, state: finalOf(out, s), ok: out.ok };
      },
    },
  ],
};

/* ============ 有向图（拓扑 / 最短路） ============ */

const DIGRAPH_LAB: LabDef<GraphState> = {
  id: 'digraph',
  name: '有向图（拓扑 / 最短路）',
  desc: '格式：顶点 ; 边（如 A B C;A->B:2 B->C:3）。可演示拓扑排序与 Dijkstra/Floyd。',
  initPlaceholder: 'A B C D E;A->B:2 A->C:4 B->C:1 B->D:7 C->D:3 D->E:1',
  parseInit: (text) => {
    const { labels, edges } = parseGraph(text);
    if (labels.length === 0) return emptyGraphState(true);
    return finalOf(graphFrom(labels, edges, true), emptyGraphState(true));
  },
  ops: [
    {
      id: 'digraph-topo',
      name: '拓扑排序（Kahn）',
      desc: '反复取出入度 0 的顶点',
      params: [],
      codeId: 'ch11-topo',
      run: (state) => {
        const s = state ?? emptyGraphState(true);
        const out = topoSteps(s);
        return { steps: out.steps, state: finalOf(out, s), ok: out.ok };
      },
    },
    {
      id: 'digraph-dijkstra',
      name: 'Dijkstra 单源最短路',
      desc: '',
      params: [{ key: 'start', label: '起点', kind: 'text', default: 'A' }],
      codeId: 'ch11-shortest',
      run: (state, p) => {
        const s = state ?? emptyGraphState(true);
        const start = p.start !== undefined && p.start.trim() !== '' ? p.start.trim() : Object.keys(s.nodes)[0] ?? 'A';
        const out = dijkstraSteps(s, start);
        return { steps: out.steps, state: finalOf(out, s), ok: out.ok };
      },
    },
    {
      id: 'digraph-floyd',
      name: 'Floyd 多源最短路',
      desc: '',
      params: [],
      codeId: 'ch11-shortest',
      run: (state) => {
        const s = state ?? emptyGraphState(true);
        const out = floydSteps(s);
        return { steps: out.steps, state: finalOf(out, s), ok: out.ok };
      },
    },
  ],
};

/* ============ 串匹配 ============ */

function emptyStringState(text = '', pattern = ''): StringState {
  return {
    kind: 'string',
    text,
    pattern,
    textIndex: 0,
    patternIndex: 0,
    matched: 0,
    next: [],
    phase: 'idle',
    foundAt: null,
    algorithm: 'BF',
    seq: 1,
  };
}

function parseStringPair(text: string): { text: string; pattern: string } {
  const parts = text.trim().split(/[\s,]+/).filter((t) => t.length > 0);
  return { text: parts[0] ?? '', pattern: parts[1] ?? '' };
}

const KMP_LAB: LabDef<StringState> = {
  id: 'kmp',
  name: '串匹配（BF / KMP）',
  desc: '输入「主串 模式串」。BF 失配时主串回退；KMP 主串指针不回退，右侧 next 表显示 j 的去向。',
  initPlaceholder: 'ABABABC ABABC',
  parseInit: (text) => {
    const { text: main, pattern } = parseStringPair(text);
    return { ...emptyStringState(main, pattern), next: buildNext(pattern) };
  },
  ops: [
    {
      id: 'bf-search',
      name: 'BF 朴素匹配',
      desc: '失配就整体右移一位，最坏 O(n×m)',
      params: [],
      codeId: 'ch07-kmp',
      run: (state) => {
        const s = state ?? emptyStringState();
        const out = bfSearchSteps(s.text, s.pattern);
        return { steps: out.steps, state: finalOf(out, s), ok: out.ok };
      },
    },
    {
      id: 'kmp-search',
      name: 'KMP（next 表）',
      desc: '失配时 i 不动，j = next[j]',
      params: [],
      codeId: 'ch07-kmp',
      run: (state) => {
        const s = state ?? emptyStringState();
        const out = kmpSearchSteps(s.text, s.pattern, false);
        return { steps: out.steps, state: finalOf(out, s), ok: out.ok };
      },
    },
    {
      id: 'kmp-nextval',
      name: 'KMP（nextval 优化）',
      desc: '相同字符不再重复回退',
      params: [],
      codeId: 'ch07-kmp',
      run: (state) => {
        const s = state ?? emptyStringState();
        const out = kmpSearchSteps(s.text, s.pattern, true);
        return { steps: out.steps, state: finalOf(out, s), ok: out.ok };
      },
    },
  ],
};

/* ============ 哈夫曼 ============ */

/** "A:5 B:9" → [{ch:'A',weight:5},…]；缺省权值按 1 处理 */
function parseSymbols(text: string): HuffSymbol[] {
  return text
    .split(/[\s,，]+/)
    .filter((t) => t.length > 0)
    .map((token) => {
      const m = token.match(/^(.+?)[:：](\d+(?:\.\d+)?)$/);
      if (m === null) return { ch: token, weight: 1 };
      return { ch: m[1]!, weight: Number(m[2]) };
    });
}

const HUFFMAN_LAB: LabDef<TreeState> = {
  id: 'huffman',
  name: '哈夫曼树',
  desc: '输入「字符:权值」。反复合并权值最小的两棵树，叶标签为字符、值为权值；最后输出编码与 WPL。',
  initPlaceholder: 'A:5 B:9 C:12 D:13 E:16 F:45',
  parseInit: (text) => huffmanDirect(parseSymbols(text)).state,
  ops: [
    {
      id: 'huffman-build',
      name: '构造哈夫曼树 + 编码',
      desc: '可用左侧初始数据，也可在下方改一组字符',
      params: [{ key: 'symbols', label: '字符:权值', kind: 'text', default: 'A:5 B:9 C:12 D:13 E:16 F:45' }],
      codeId: 'ch08-huffman',
      run: (state, p) => {
        const text = p.symbols !== undefined && p.symbols.trim() !== '' ? p.symbols : 'A:5 B:9 C:12 D:13 E:16 F:45';
        const out = huffmanSteps(parseSymbols(text));
        const fallback = huffmanDirect(parseSymbols(text)).state;
        void state;
        return { steps: out.steps, state: finalOf(out, fallback), ok: out.ok };
      },
    },
  ],
};

/* ============ AVL ============ */

const AVL_LAB: LabDef<TreeState> = {
  id: 'avl',
  name: 'AVL 树',
  desc: '插入后自动平衡，节点下方显示平衡因子 BF。注意 LL / RR / LR / RL 四种旋转。',
  initPlaceholder: '50 30 70 20 40 60 80',
  parseInit: (text) => avlFrom(parseNumbers(text)),
  ops: [
    {
      id: 'avl-insert',
      name: '插入 insert(value)',
      desc: '试插 10（LL）、90（RR）、55（RL）等观察旋转',
      params: [{ key: 'value', label: '值', kind: 'number', default: '55' }],
      codeId: 'ch09-avl',
      run: (state, p) => {
        const out = avlInsertSteps(state ?? emptyAvl(), num(p, 'value'));
        return { steps: out.steps, state: finalOf(out, state ?? emptyAvl()), ok: out.ok };
      },
    },
  ],
};

/* ============ 哈希表 ============ */

function parseHashKeys(text: string): number[] {
  return parseNumbers(text);
}

const HASH_CHAIN_LAB: LabDef<HashState> = {
  id: 'hash-chaining',
  name: '哈希表（拉链法）',
  desc: 'H(key) = key mod 11。同义词挂入同一个桶的链表；装填因子 α 可大于 1。',
  initPlaceholder: '22 41 53 46 30 13 1',
  parseInit: (text) => hashFrom(parseHashKeys(text), 11, 'chaining'),
  ops: [
    {
      id: 'hash-chain-insert',
      name: '插入 insert(key)',
      desc: '先求余定位，再检查桶内是否重复',
      params: [{ key: 'key', label: '关键字', kind: 'number', default: '27' }],
      codeId: 'ch12-hash',
      run: (state, p) => {
        const s = state ?? hashFrom([], 11, 'chaining');
        const out = hashChainingInsertSteps(s, num(p, 'key'));
        return { steps: out.steps, state: finalOf(out, s), ok: out.ok };
      },
    },
    {
      id: 'hash-chain-search',
      name: '查找 search(key)',
      desc: '求余 + 沿链顺序比较',
      params: [{ key: 'key', label: '关键字', kind: 'number', default: '46' }],
      codeId: 'ch12-hash',
      run: (state, p) => {
        const s = state ?? hashFrom([], 11, 'chaining');
        const out = hashChainingSearchSteps(s, num(p, 'key'));
        return { steps: out.steps, state: finalOf(out, s), ok: out.ok };
      },
    },
  ],
};

const HASH_LINEAR_LAB: LabDef<HashState> = {
  id: 'hash-linear',
  name: '哈希表（线性探测）',
  desc: 'H(key) = key mod 11。冲突就往后找空槽；注意删除标记与堆积现象。',
  initPlaceholder: '22 41 53 46 30 13 1',
  parseInit: (text) => hashFrom(parseHashKeys(text), 11, 'linear'),
  ops: [
    {
      id: 'hash-linear-insert',
      name: '插入 insert(key)',
      desc: '冲突时依次探测 (idx+1) mod m',
      params: [{ key: 'key', label: '关键字', kind: 'number', default: '41' }],
      codeId: 'ch12-hash',
      run: (state, p) => {
        const s = state ?? hashFrom([], 11, 'linear');
        const out = hashLinearInsertSteps(s, num(p, 'key'));
        return { steps: out.steps, state: finalOf(out, s), ok: out.ok };
      },
    },
    {
      id: 'hash-linear-search',
      name: '查找 search(key)',
      desc: '遇到空槽即可判定失败',
      params: [{ key: 'key', label: '关键字', kind: 'number', default: '46' }],
      codeId: 'ch12-hash',
      run: (state, p) => {
        const s = state ?? hashFrom([], 11, 'linear');
        const out = hashLinearSearchSteps(s, num(p, 'key'));
        return { steps: out.steps, state: finalOf(out, s), ok: out.ok };
      },
    },
  ],
};

/** 拖动节点（直接状态更新，不产生步骤） */
export const graphMove = graphMoveNode;

export const ADVANCED_LABS = [
  TREE_LAB,
  BST_LAB,
  AVL_LAB,
  HEAP_LAB,
  GRAPH_LAB,
  DIGRAPH_LAB,
  KMP_LAB,
  HUFFMAN_LAB,
  HASH_CHAIN_LAB,
  HASH_LINEAR_LAB,
];

export { opCodeBase as opCode };
export type { LabOpDef };
