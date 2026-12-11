/**
 * 哈夫曼树与哈夫曼编码（教材第 8 章扩展）。
 * 步骤状态复用 TreeState：构造中 forest 保存森林，结束后 root 指向最终树；
 * 叶节点 label 显示字符，value 为权值。
 */
import { SimMem, StepRecorder, otherVar } from '../recorder';
import type { Step, TreeState, TreeNodeV, VizOutcome } from '../types';
import { buildLineMap } from '../utils/code-lines';

export interface HuffSymbol {
  ch: string;
  weight: number;
}

export const HUFFMAN_C_CODE: string[] = [
  '/* 哈夫曼树：每次合并权值最小的两棵树 */',
  '#include <stdio.h>',
  '#include <stdlib.h>',
  '',
  'typedef struct HTNode {',
  '    int weight;',
  '    int parent, lchild, rchild;',
  '} HTNode;',
  '',
  '/* 在 0..n-1 中选两个 parent 为 -1 且权值最小的结点 */',
  'void selectTwo(HTNode ht[], int n, int *s1, int *s2) {',
  '    *s1 = *s2 = -1;',
  '    for (int i = 0; i < n; i++) {',
  '        if (ht[i].parent != -1) continue;',
  '        if (*s1 == -1 || ht[i].weight < ht[*s1].weight) {',
  '            *s2 = *s1;',
  '            *s1 = i;',
  '        } else if (*s2 == -1 || ht[i].weight < ht[*s2].weight) {',
  '            *s2 = i;',
  '        }',
  '    }',
  '}',
  '',
  '/* n 个叶子，共 2n-1 个结点；新结点依次放在 n..2n-2 */',
  'void buildHuffman(HTNode ht[], int n) {',
  '    for (int i = 0; i < 2 * n - 1; i++) {',
  '        ht[i].parent = ht[i].lchild = ht[i].rchild = -1;',
  '    }',
  '    for (int i = 0; i < n - 1; i++) {',
  '        int s1, s2;',
  '        selectTwo(ht, n + i, &s1, &s2);',
  '        ht[n + i].weight = ht[s1].weight + ht[s2].weight;',
  '        ht[n + i].lchild = s1;',
  '        ht[n + i].rchild = s2;',
  '        ht[s1].parent = ht[s2].parent = n + i;',
  '    }',
  '}',
  '',
  '/* 从叶子往根回溯：左孩子记 0，右孩子记 1，再逆序 */',
  'void buildCodes(HTNode ht[], int n, char *codes[]) {',
  '    char tmp[100];',
  '    for (int i = 0; i < n; i++) {',
  '        int len = 0, p = i;',
  '        while (ht[p].parent != -1) {',
  '            int parent = ht[p].parent;',
  '            tmp[len++] = (ht[parent].rchild == p) ? \'1\' : \'0\';',
  '            p = parent;',
  '        }',
  '        codes[i] = (char *)malloc(len + 1);',
  '        for (int k = 0; k < len; k++) codes[i][k] = tmp[len - 1 - k];',
  '        codes[i][len] = 0;',
  '    }',
  '}',
];

export const HL = buildLineMap(HUFFMAN_C_CODE, {
  selectFn: 'void selectTwo(',
  selectLoop: 'for (int i = 0; i < n; i++) {',
  mergeNew: 'ht[n + i].weight = ht[s1].weight + ht[s2].weight;',
  mergeChildL: 'ht[n + i].lchild = s1;',
  mergeParent: 'ht[s1].parent = ht[s2].parent = n + i;',
  codeFn: 'void buildCodes(',
  codeBack: 'while (ht[p].parent != -1) {',
  codeBit: "tmp[len++] = (ht[parent].rchild == p)",
});

export interface HuffmanResult {
  state: TreeState;
  codes: Record<string, string>;
  wpl: number;
}

export interface HuffmanOutcome extends VizOutcome<TreeState> {
  codes: Record<string, string>;
  wpl: number;
}

function emptyHuffmanTree(): TreeState {
  return {
    kind: 'tree',
    nodes: {},
    root: null,
    pointers: [],
    visitOrder: [],
    visitValues: [],
    forest: [],
    nextAddr: 0x8000,
    seq: 0,
  };
}

function validate(symbols: HuffSymbol[]): string | null {
  if (symbols.length === 0) return '至少需要一个字符及其权值。';
  if (symbols.length === 1) return '只有一个字符时不需要编码（或固定为 0），请至少输入两个字符。';
  const seen = new Set<string>();
  for (const s of symbols) {
    if (!Number.isFinite(s.weight) || s.weight <= 0) return `字符 ${s.ch} 的权值必须是正数。`;
    if (seen.has(s.ch)) return `字符 ${s.ch} 重复。`;
    seen.add(s.ch);
  }
  return null;
}

/** 合并过程（步骤版） */
export function huffmanSteps(symbols: HuffSymbol[]): HuffmanOutcome {
  const rec = new StepRecorder<TreeState>(emptyHuffmanTree());
  const mem = new SimMem(0x8000);
  const invalid = validate(symbols);
  if (invalid !== null) {
    rec.fail('输入不合法', invalid, HL.selectFn);
    return { ...rec.finish(), codes: {}, wpl: 0 };
  }

  const forest: string[] = symbols.map((s, i) => {
    const id = `h${i}`;
    mem.allocObject(id, `Leaf(${s.ch})`, `weight=${s.weight}`, 'HTNode');
    rec.record({
      type: 'create',
      title: `叶子结点 ${s.ch}：weight = ${s.weight}`,
      description: `每个字符先作为一棵单结点树，权值是它的出现次数（频率）。`,
      codeLine: HL.selectFn,
      variables: [otherVar(s.ch, String(s.weight))],
      highlight: [id],
      mutate: (s2) => {
        s2.nodes[id] = { id, value: s.weight, left: null, right: null, label: s.ch };
        s2.forest = [...(s2.forest ?? []), id];
        s2.seq = i + 1;
        s2.nextAddr = mem.heapTop;
      },
    });
    return id;
  });

  rec.record({
    type: 'init',
    title: `森林中有 ${forest.length} 棵单结点树`,
    description: '哈夫曼算法：反复取出权值最小的两棵树，合并成一棵新树，直到只剩一棵。',
    beginnerNote: '权值越小的字符离根越远，编码越长；权值越大离根越近，编码越短。这样总编码长度（WPL）最小。',
    codeLine: HL.selectLoop,
    variables: symbols.map((s) => otherVar(s.ch, String(s.weight))),
  });

  const active = [...forest];
  const weights = new Map<string, number>(symbols.map((s, i) => [`h${i}`, s.weight]));
  let nextIndex = symbols.length;

  while (active.length > 1) {
    const sorted = [...active].sort((a, b) => (weights.get(a)! - weights.get(b)!) || a.localeCompare(b));
    const a = sorted[0]!;
    const b = sorted[1]!;
    const wa = weights.get(a)!;
    const wb = weights.get(b)!;
    const parent = `h${nextIndex}`;
    nextIndex += 1;
    const total = wa + wb;

    rec.record({
      type: 'compare',
      title: `选出最小的两棵：${wa} 和 ${wb}`,
      description: `在 ${active.length} 棵树中，${wa} 与 ${wb} 权值最小。合并后新权值为 ${total}。`,
      codeLine: HL.selectLoop,
      variables: [otherVar('左', String(wa)), otherVar('右', String(wb)), otherVar('新权值', String(total))],
      highlight: [a, b],
      mutate: (s) => {
        s.pointers = [
          { name: 's1', target: a },
          { name: 's2', target: b },
        ];
      },
    });

    mem.allocObject(parent, `Node(${total})`, `weight=${total}`, 'HTNode');
    weights.set(parent, total);
    rec.record({
      type: 'create',
      title: `合并 ${wa} + ${wb} = ${total}：新结点成为两棵树的父结点`,
      description: `新结点左孩子接 ${wa}，右孩子接 ${wb}。森林减少一棵树。`,
      codeLine: HL.mergeNew,
      variables: [otherVar('新结点权值', String(total))],
      memory: mem.snapshot(),
      highlight: [a, b, parent],
      mutate: (s) => {
        s.nodes[parent] = { id: parent, value: total, left: a, right: b };
        const nextForest = [...(s.forest ?? []).filter((id) => id !== a && id !== b), parent];
        s.forest = nextForest;
        s.root = nextForest.length === 1 ? parent : null;
        s.seq = nextIndex;
        s.nextAddr = mem.heapTop;
        s.pointers = [];
      },
    });

    active.splice(active.indexOf(a), 1);
    active.splice(active.indexOf(b), 1);
    active.push(parent);
  }

  const root = active[0]!;
  rec.record({
    type: 'info',
    title: '森林只剩一棵树：哈夫曼树构造完成',
    description: '所有字符都在叶子上；没有任何字符编码是另一个字符编码的前缀，因此解码无歧义。',
    codeLine: HL.mergeParent,
    highlight: [root],
    memory: mem.snapshot(),
    mutate: (s) => {
      s.forest = undefined;
      s.root = root;
    },
  });

  // 生成编码
  const codes: Record<string, string> = {};
  let wpl = 0;
  function walk(id: string | null, path: string, depth: number): void {
    if (id === null) return;
    const node = rec.state.nodes[id]!;
    if (node.left === null && node.right === null) {
      codes[node.label ?? String(node.value)] = path === '' ? '0' : path;
      wpl += node.value * depth;
      rec.record({
        type: 'visit',
        title: `字符 ${node.label ?? '?'}：编码 ${path === '' ? '0' : path}（长度 ${Math.max(depth, 1)}）`,
        description: `从根走到叶子的路径：左 0、右 1。该字符出现 ${node.value} 次，贡献 ${node.value} × ${depth} = ${node.value * depth} 的编码长度。`,
        codeLine: HL.codeBit,
        variables: [otherVar('字符', node.label ?? '?'), otherVar('编码', path === '' ? '0' : path)],
        highlight: [id],
        memory: mem.snapshot(),
        mutate: (s) => {
          s.visitOrder = [...(s.visitOrder ?? []), id];
          s.visitValues = [...(s.visitValues ?? []), node.value];
        },
      });
      return;
    }
    rec.record({
      type: 'move',
      title: `经过内部结点 ${node.value}：继续向${node.left !== null && node.right !== null ? '下' : '前'}走`,
      description: '哈夫曼树是严格二叉树：每个内部结点都有两个孩子。',
      codeLine: HL.codeBack,
      highlight: [id],
    });
    walk(node.left, `${path}0`, depth + 1);
    walk(node.right, `${path}1`, depth + 1);
  }
  walk(root, '', 0);

  const codeList = Object.entries(codes)
    .map(([ch, code]) => `${ch}=${code}`)
    .join('，');
  rec.record({
    type: 'mark',
    title: `编码完成：WPL = ${wpl}`,
    description: `码表：${codeList}。WPL（带权路径长度）= Σ(权值 × 路径长度) = ${wpl}。`,
    beginnerNote: 'WPL 越小，整体编码越短。哈夫曼树正是 WPL 最小的二叉树，所以又叫最优二叉树。',
    codeLine: HL.codeFn,
    variables: Object.entries(codes).map(([ch, code]) => otherVar(ch, code)),
    memory: mem.snapshot(),
    mutate: (s) => {
      s.forest = undefined;
      s.root = root;
      s.pointers = [];
    },
  });

  const outcome = rec.finish();
  return { ...outcome, codes, wpl };
}

/** 纯函数版：返回编码表与 WPL（实验室初始化/测试用） */
export function huffmanDirect(symbols: HuffSymbol[]): HuffmanResult {
  const outcome = huffmanSteps(symbols);
  const last = outcome.steps[outcome.steps.length - 1];
  return {
    state: last === undefined ? emptyHuffmanTree() : (last.afterState as TreeState),
    codes: outcome.codes,
    wpl: outcome.wpl,
  };
}

/** 计算整棵二叉树（所有叶子带权）的 WPL */
export function treeWpl(state: TreeState): number {
  let wpl = 0;
  function walk(id: string | null, depth: number): void {
    if (id === null) return;
    const node = state.nodes[id];
    if (node === undefined) return;
    if (node.left === null && node.right === null) {
      wpl += node.value * depth;
      return;
    }
    walk(node.left, depth + 1);
    walk(node.right, depth + 1);
  }
  walk(state.root, 0);
  return wpl;
}

export type HuffmanStep = Step<TreeState>;
export type { TreeNodeV };
