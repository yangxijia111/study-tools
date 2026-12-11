/**
 * AVL 平衡二叉树：插入 + LL/RR/LR/RL 四种旋转（教材第 9 章扩展）。
 * 复用 TreeState；每个节点的 label 显示平衡因子 BF。
 */
import { StepRecorder, otherVar } from '../recorder';
import type { Step, TreeState, VizOutcome } from '../types';
import { buildLineMap } from '../utils/code-lines';

export const AVL_C_CODE: string[] = [
  '/* AVL 树：任一结点左右子树高度差不超过 1 */',
  '#include <stdio.h>',
  '#include <stdlib.h>',
  '',
  'typedef struct AVLNode {',
  '    int data;',
  '    int height;',
  '    struct AVLNode *left, *right;',
  '} AVLNode;',
  '',
  'int height(AVLNode *node) {',
  '    return node == NULL ? 0 : node->height;',
  '}',
  '',
  'int max(int a, int b) {',
  '    return a > b ? a : b;',
  '}',
  '',
  'void updateHeight(AVLNode *node) {',
  '    node->height = 1 + max(height(node->left), height(node->right));',
  '}',
  '',
  '/* LL：在左孩子的左子树插入，对 y 右旋 */',
  'AVLNode *rotateRight(AVLNode *y) {',
  '    AVLNode *x = y->left;',
  '    AVLNode *t2 = x->right;',
  '    x->right = y;',
  '    y->left = t2;',
  '    updateHeight(y);',
  '    updateHeight(x);',
  '    return x;                 /* x 成为子树新根 */',
  '}',
  '',
  '/* RR：在右孩子的右子树插入，对 x 左旋 */',
  'AVLNode *rotateLeft(AVLNode *x) {',
  '    AVLNode *y = x->right;',
  '    AVLNode *t2 = y->left;',
  '    y->left = x;',
  '    x->right = t2;',
  '    updateHeight(x);',
  '    updateHeight(y);',
  '    return y;',
  '}',
  '',
  'AVLNode *insertAVL(AVLNode *root, int value) {',
  '    if (root == NULL) {',
  '        AVLNode *node = (AVLNode *)malloc(sizeof(AVLNode));',
  '        node->data = value;',
  '        node->height = 1;',
  '        node->left = node->right = NULL;',
  '        return node;',
  '    }',
  '    if (value < root->data) {',
  '        root->left = insertAVL(root->left, value);',
  '    } else if (value > root->data) {',
  '        root->right = insertAVL(root->right, value);',
  '    } else {',
  '        return root;          /* 重复值不插入 */',
  '    }',
  '',
  '    updateHeight(root);',
  '    int bf = height(root->left) - height(root->right);',
  '',
  '    if (bf > 1 && value < root->left->data) {',
  '        return rotateRight(root);                  /* LL */',
  '    }',
  '    if (bf < -1 && value > root->right->data) {',
  '        return rotateLeft(root);                   /* RR */',
  '    }',
  '    if (bf > 1 && value > root->left->data) {',
  '        root->left = rotateLeft(root->left);       /* LR：先左旋左孩子 */',
  '        return rotateRight(root);                  /*     再右旋自己 */',
  '    }',
  '    if (bf < -1 && value < root->right->data) {',
  '        root->right = rotateRight(root->right);    /* RL：先右旋右孩子 */',
  '        return rotateLeft(root);                   /*     再左旋自己 */',
  '    }',
  '    return root;',
  '}',
];

export const AL = buildLineMap(AVL_C_CODE, {
  heightFn: 'int height(AVLNode *node) {',
  updateFn: 'void updateHeight(AVLNode *node) {',
  rotR: 'AVLNode *rotateRight(AVLNode *y) {',
  rotL: 'AVLNode *rotateLeft(AVLNode *x) {',
  insertFn: 'AVLNode *insertAVL(AVLNode *root, int value) {',
  insertMalloc: 'AVLNode *node = (AVLNode *)malloc(sizeof(AVLNode));',
  insertLess: 'root->left = insertAVL(root->left, value);',
  insertGreater: 'root->right = insertAVL(root->right, value);',
  updateCall: 'updateHeight(root);',
  bfLine: 'int bf = height(root->left) - height(root->right);',
  llLine: 'return rotateRight(root);                  /* LL */',
  rrLine: 'return rotateLeft(root);                   /* RR */',
  lrFirst: 'root->left = rotateLeft(root->left);',
  lrSecond: 'return rotateRight(root);                  /*     再右旋自己 */',
  rlFirst: 'root->right = rotateRight(root->right);',
  rlSecond: 'return rotateLeft(root);                   /*     再左旋自己 */',
});

export function emptyAvl(): TreeState {
  return {
    kind: 'tree',
    nodes: {},
    root: null,
    pointers: [],
    visitOrder: [],
    visitValues: [],
    nextAddr: 0x8000,
    seq: 1,
  };
}

function heightsOf(state: TreeState): Map<string, number> {
  const heights = new Map<string, number>();
  const seen = new Set<string>();
  function walk(id: string | null): number {
    if (id === null) return 0;
    if (seen.has(id)) return heights.get(id) ?? 0;
    const node = state.nodes[id];
    if (node === undefined) return 0;
    const h = 1 + Math.max(walk(node.left), walk(node.right));
    seen.add(id);
    heights.set(id, h);
    return h;
  }
  walk(state.root);
  return heights;
}

function annotate(state: TreeState, heights: Map<string, number>): void {
  for (const node of Object.values(state.nodes)) {
    const bf = (heights.get(node.left ?? '') ?? 0) - (heights.get(node.right ?? '') ?? 0);
    node.label = `BF=${bf}`;
  }
}

interface WorkCtx {
  work: TreeState;
  heights: Map<string, number>;
}

interface Ctx extends WorkCtx {
  rec: StepRecorder<TreeState>;
}

type StepMeta = {
  type: Step<TreeState>['type'];
  title: string;
  description: string;
  beginnerNote?: string;
  codeLine: number;
  highlight?: string[];
  variables?: Step<TreeState>['variables'];
};

/** 记录一步：把当前工作状态整体写入快照 */
function commit(ctx: Ctx, meta: StepMeta): void {
  annotate(ctx.work, ctx.heights);
  const snapshot = structuredClone(ctx.work);
  ctx.rec.record({
    ...meta,
    highlight: meta.highlight ?? [],
    variables: meta.variables ?? [],
    mutate: (s) => {
      Object.assign(s, snapshot);
    },
  });
}

function heightOf(ctx: WorkCtx, id: string | null): number {
  return id === null ? 0 : (ctx.heights.get(id) ?? 0);
}

function updateHeight(ctx: WorkCtx, id: string): void {
  const node = ctx.work.nodes[id];
  if (node === undefined) return;
  ctx.heights.set(id, 1 + Math.max(heightOf(ctx, node.left), heightOf(ctx, node.right)));
}

function bfOf(ctx: WorkCtx, id: string): number {
  const node = ctx.work.nodes[id]!;
  return heightOf(ctx, node.left) - heightOf(ctx, node.right);
}

function rotateRight(ctx: WorkCtx, yId: string): string {
  const y = ctx.work.nodes[yId]!;
  const xId = y.left!;
  const x = ctx.work.nodes[xId]!;
  const t2 = x.right;
  x.right = yId;
  y.left = t2;
  updateHeight(ctx, yId);
  updateHeight(ctx, xId);
  return xId;
}

function rotateLeft(ctx: WorkCtx, xId: string): string {
  const x = ctx.work.nodes[xId]!;
  const yId = x.right!;
  const y = ctx.work.nodes[yId]!;
  const t2 = y.left;
  y.left = xId;
  x.right = t2;
  updateHeight(ctx, xId);
  updateHeight(ctx, yId);
  return yId;
}

/* ============ 纯构建（实验室初始化） ============ */

function pureInsert(ctx: WorkCtx, id: string | null, value: number): string {
  if (id === null) {
    const nodeId = `a${ctx.work.seq}`;
    ctx.work.seq += 1;
    ctx.work.nodes[nodeId] = { id: nodeId, value, left: null, right: null };
    ctx.heights.set(nodeId, 1);
    return nodeId;
  }
  const node = ctx.work.nodes[id]!;
  if (value < node.value) node.left = pureInsert(ctx, node.left, value);
  else if (value > node.value) node.right = pureInsert(ctx, node.right, value);
  else return id;

  updateHeight(ctx, id);
  const bf = bfOf(ctx, id);
  if (bf > 1 && value < ctx.work.nodes[node.left!]!.value) return rotateRight(ctx, id);
  if (bf < -1 && value > ctx.work.nodes[node.right!]!.value) return rotateLeft(ctx, id);
  if (bf > 1 && value > ctx.work.nodes[node.left!]!.value) {
    node.left = rotateLeft(ctx, node.left!);
    return rotateRight(ctx, id);
  }
  if (bf < -1 && value < ctx.work.nodes[node.right!]!.value) {
    node.right = rotateRight(ctx, node.right!);
    return rotateLeft(ctx, id);
  }
  return id;
}

export function avlFrom(values: number[]): TreeState {
  const work = emptyAvl();
  const heights = new Map<string, number>();
  const ctx: WorkCtx = { work, heights };
  for (const value of values) {
    work.root = pureInsert(ctx, work.root, value);
  }
  annotate(work, heights);
  return work;
}

/* ============ 插入（步骤版） ============ */

export function avlInsertSteps(state: TreeState, value: number): VizOutcome<TreeState> {
  const work = structuredClone(state);
  const heights = heightsOf(work);
  const rec = new StepRecorder<TreeState>(work);
  const ctx: Ctx = { work, heights, rec };
  annotate(work, heights);

  rec.record({
    type: 'init',
    title: `AVL 插入 ${value}：先按 BST 规则找位置`,
    description: '插入后沿路径回溯，更新高度、计算平衡因子 BF = h(左) - h(右)。|BF| > 1 时旋转修复。',
    beginnerNote: 'AVL 是"会自我平衡的 BST"。四种失衡对应四种旋转：LL 右旋、RR 左旋、LR 先左后右、RL 先右后左。',
    codeLine: AL.insertFn,
    variables: [otherVar('插入值', String(value))],
    highlight: [work.root ?? ''].filter(Boolean),
  });

  function insert(id: string | null): string {
    if (id === null) {
      const nodeId = `a${work.seq}`;
      work.seq += 1;
      work.nodes[nodeId] = { id: nodeId, value, left: null, right: null };
      heights.set(nodeId, 1);
      commit(ctx, {
        type: 'create',
        title: `走到空位：new 结点 ${value}，height = 1，BF = 0`,
        description: '新结点一定是叶子，左右子树高度都为 0。',
        codeLine: AL.insertMalloc,
        highlight: [nodeId],
        variables: [otherVar('插入值', String(value))],
      });
      return nodeId;
    }

    const node = work.nodes[id]!;
    if (value < node.value) {
      commit(ctx, {
        type: 'compare',
        title: `${value} < ${node.value}：进入左子树`,
        description: 'BST 性质：更小的值只可能在左边。',
        codeLine: AL.insertLess,
        highlight: [id, node.left ?? ''].filter(Boolean),
      });
      node.left = insert(node.left);
    } else if (value > node.value) {
      commit(ctx, {
        type: 'compare',
        title: `${value} > ${node.value}：进入右子树`,
        description: 'BST 性质：更大的值只可能在右边。',
        codeLine: AL.insertGreater,
        highlight: [id, node.right ?? ''].filter(Boolean),
      });
      node.right = insert(node.right);
    } else {
      commit(ctx, {
        type: 'info',
        title: `${value} == ${node.value}：重复值，不插入`,
        description: 'AVL 树同样不保存重复值。',
        codeLine: AL.insertFn,
        highlight: [id],
      });
      return id;
    }

    updateHeight(ctx, id);
    const bf = bfOf(ctx, id);
    commit(ctx, {
      type: 'info',
      title: `回到 ${node.value}：更新高度为 ${heights.get(id)}，BF = ${bf}`,
      description: bf > 1 || bf < -1 ? `|BF| = ${Math.abs(bf)} > 1，失衡！需要旋转。` : '|BF| ≤ 1，仍然平衡。',
      codeLine: AL.bfLine,
      highlight: [id],
      variables: [otherVar('BF', String(bf))],
    });

    if (bf > 1 && value < work.nodes[node.left!]!.value) {
      const newRoot = rotateRight(ctx, id);
      commit(ctx, {
        type: 'assign',
        title: `LL 型（BF=${bf}，新值插在左孩子的左边）：对 ${node.value} 右旋`,
        description: `左孩子 ${work.nodes[newRoot]!.value} 上升为新子树根，${node.value} 变成它的右孩子。`,
        codeLine: AL.llLine,
        highlight: [id, newRoot],
        variables: [otherVar('旋转', 'LL 右旋')],
      });
      return newRoot;
    }
    if (bf < -1 && value > work.nodes[node.right!]!.value) {
      const newRoot = rotateLeft(ctx, id);
      commit(ctx, {
        type: 'assign',
        title: `RR 型（BF=${bf}，新值插在右孩子的右边）：对 ${node.value} 左旋`,
        description: `右孩子 ${work.nodes[newRoot]!.value} 上升为新子树根，${node.value} 变成它的左孩子。`,
        codeLine: AL.rrLine,
        highlight: [id, newRoot],
        variables: [otherVar('旋转', 'RR 左旋')],
      });
      return newRoot;
    }
    if (bf > 1 && value > work.nodes[node.left!]!.value) {
      node.left = rotateLeft(ctx, node.left!);
      commit(ctx, {
        type: 'assign',
        title: `LR 型：先对左孩子 ${work.nodes[node.left!]!.value} 左旋`,
        description: '新值插在左孩子的右子树，一次右旋解决不了，先把左孩子左旋变成 LL 型。',
        codeLine: AL.lrFirst,
        highlight: [id, node.left!],
      });
      const newRoot = rotateRight(ctx, id);
      commit(ctx, {
        type: 'assign',
        title: `再对 ${node.value} 右旋：LR 调整完成`,
        description: `新的子树根是 ${work.nodes[newRoot]!.value}。`,
        codeLine: AL.lrSecond,
        highlight: [id, newRoot],
        variables: [otherVar('旋转', 'LR 先左后右')],
      });
      return newRoot;
    }
    if (bf < -1 && value < work.nodes[node.right!]!.value) {
      node.right = rotateRight(ctx, node.right!);
      commit(ctx, {
        type: 'assign',
        title: `RL 型：先对右孩子 ${work.nodes[node.right!]!.value} 右旋`,
        description: '新值插在右孩子的左子树，先把右孩子右旋变成 RR 型。',
        codeLine: AL.rlFirst,
        highlight: [id, node.right!],
      });
      const newRoot = rotateLeft(ctx, id);
      commit(ctx, {
        type: 'assign',
        title: `再对 ${node.value} 左旋：RL 调整完成`,
        description: `新的子树根是 ${work.nodes[newRoot]!.value}。`,
        codeLine: AL.rlSecond,
        highlight: [id, newRoot],
        variables: [otherVar('旋转', 'RL 先右后左')],
      });
      return newRoot;
    }
    return id;
  }

  work.root = insert(work.root);
  annotate(work, heights);
  const lastSnapshot = structuredClone(work);
  rec.record({
    type: 'mark',
    title: `AVL 插入完成，root = ${lastSnapshot.root !== null ? lastSnapshot.nodes[lastSnapshot.root]?.value : 'NULL'}`,
    description: `整棵树重新满足：每个结点的 |BF| ≤ 1，高度 ${lastSnapshot.root !== null ? (heights.get(lastSnapshot.root) ?? 0) : 0}。`,
    codeLine: AL.updateFn,
    highlight: [lastSnapshot.root ?? ''].filter(Boolean),
    mutate: (s) => {
      Object.assign(s, lastSnapshot);
    },
  });

  return rec.finish();
}

/** 中序序列（验证 BST 性质） */
export function avlInorder(state: TreeState): number[] {
  const out: number[] = [];
  function walk(id: string | null): void {
    if (id === null) return;
    const node = state.nodes[id];
    if (node === undefined) return;
    walk(node.left);
    out.push(node.value);
    walk(node.right);
  }
  walk(state.root);
  return out;
}

/** 树高（空树为 0） */
export function avlHeight(state: TreeState): number {
  function walk(id: string | null): number {
    if (id === null) return 0;
    const node = state.nodes[id];
    if (node === undefined) return 0;
    return 1 + Math.max(walk(node.left), walk(node.right));
  }
  return walk(state.root);
}

export type AVLStep = Step<TreeState>;
