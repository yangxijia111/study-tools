/**
 * 哈希表（链地址法 / Separate Chaining）：
 * h(k) = (k 的字符码之和) mod m 定位槽位；冲突的键在同一条链上顺序存放。
 * 操作逐步展示：哈希计算 → 定位桶 → 沿链比较 → 插入（尾接）/命中/未命中/删除。
 */
import type { HashInput } from '../../registry';
import type { ElementState, HashFrame, HashBucketView } from '../../step/frame';
import type { VizStep } from '../../step/step';
import type { StepSemantic } from '../../step/semantic';

/** 哈希伪代码：
 * 0  procedure hashOp(T, k, m, op)
 * 1    i ← (Σ k 的字符码) mod m        // 哈希函数定位槽位
 * 2    p ← T[i] 的链表头
 * 3    while p ≠ null 且 p.key ≠ k do  // 沿链逐个比较
 * 4      p ← p.next
 * 5    if op = search then return 找到 / 未找到
 * 6    if op = delete then 摘除该节点
 * 7    if op = insert then 新节点接入链尾  // 链地址法：冲突不换桶，挂链上
 * 8  end procedure
 */

/** 键的哈希值：字符码之和 mod 桶数（教学用确定性哈希；validate 保证仅小写字母） */
export function hashOf(key: string, buckets: number): number {
  let sum = 0;
  for (const ch of key) sum += ch.charCodeAt(0);
  return sum % buckets;
}

/** 哈希函数的展示公式，如 "h('cat') = (99+97+116) mod 8 = 2" */
export function hashFormula(key: string, buckets: number): string {
  const codes = [...key].map((c) => c.charCodeAt(0));
  const sum = codes.reduce((a, b) => a + b, 0);
  return `h('${key}') = (${codes.join('+')}) mod ${buckets} = ${sum % buckets}`;
}

interface TableModel {
  /** 桶 → 链（表头 → 表尾） */
  chains: { id: string; key: string }[][];
  nodeSeq: number;
}

function snapshot(
  model: TableModel,
  input: HashInput,
  opts: {
    activeBucket?: number | null;
    activeNodes?: Set<string>;
    bucketStates?: Record<number, ElementState>;
    nodeStates?: Record<string, ElementState>;
    formula?: string | null;
    message: string;
    lines: number[];
    counters: Record<string, number>;
    semantic?: StepSemantic;
  },
): VizStep {
  const rows: HashBucketView[] = model.chains.map((chain, i) => ({
    index: i,
    state: opts.bucketStates?.[i] ?? (opts.activeBucket === i ? 'active' : 'normal'),
    chain: chain.map((n) => ({
      id: n.id,
      key: n.key,
      state: opts.nodeStates?.[n.id] ?? (opts.activeNodes?.has(n.id) ? 'active' : 'normal'),
    })),
  }));
  const frame: HashFrame = {
    kind: 'hash',
    buckets: input.buckets,
    rows,
    activeBucket: opts.activeBucket ?? null,
    formula: opts.formula ?? null,
    message: opts.message,
  };
  return {
    frame,
    description: opts.message,
    pseudocodeLines: opts.lines,
    counters: { ...opts.counters },
    ...(opts.semantic ? { semantic: opts.semantic } : {}),
  };
}

export function* hashTableGen(input: HashInput): Generator<VizStep, void, void> {
  const m = input.buckets;
  const model: TableModel = { chains: Array.from({ length: m }, () => []), nodeSeq: 0 };
  const counters = { probes: 0, writes: 0 };
  for (const key of input.initial) {
    model.chains[hashOf(key, m)]!.push({ id: `n${model.nodeSeq++}`, key });
  }
  const op = input.operation;
  const opName = op.op === 'insert' ? '插入' : op.op === 'search' ? '查找' : '删除';

  const totalKeys = input.initial.length;
  yield snapshot(model, input, {
    message: `初始哈希表：${m} 个桶，已存 ${totalKeys} 个键（链地址法：冲突的键挂在同一桶的链上）`,
    lines: [0],
    counters,
  });

  const slot = hashOf(op.key, m);
  const formula = hashFormula(op.key, m);
  yield snapshot(model, input, {
    activeBucket: slot,
    formula,
    message: `计算 ${opName} 键 '${op.key}' 的哈希：${formula}，定位到桶 ${slot}`,
    lines: [1],
    counters,
    semantic: { type: 'hash-slot', key: op.key, slot, charSum: [...op.key].reduce((a, c) => a + c.charCodeAt(0), 0), buckets: m },
  });

  // 沿链查找（insert 也先查重：键唯一）
  const chain = model.chains[slot]!;
  let hitIndex = -1;
  for (let i = 0; i < chain.length; i++) {
    const node = chain[i]!;
    counters.probes++;
    const equal = node.key === op.key;
    yield snapshot(model, input, {
      activeBucket: slot,
      activeNodes: new Set([node.id]),
      formula,
      message: equal
        ? `链上第 ${i + 1} 个键 '${node.key}' 等于目标 '${op.key}'：命中`
        : `链上第 ${i + 1} 个键 '${node.key}' ≠ 目标 '${op.key}'，继续比较下一个`,
      lines: [3, 4],
      counters,
      semantic: { type: 'hash-probe', slot, index: i, key: node.key, target: op.key, equal },
    });
    if (equal) {
      hitIndex = i;
      break;
    }
  }

  if (op.op === 'search') {
    if (hitIndex >= 0) {
      const node = chain[hitIndex]!;
      yield snapshot(model, input, {
        activeBucket: slot,
        nodeStates: { [node.id]: 'success' },
        formula,
        message: `查找成功：'${op.key}' 在桶 ${slot} 的链上第 ${hitIndex + 1} 个位置`,
        lines: [5],
        counters,
        semantic: { type: 'hash-found', slot, index: hitIndex, key: op.key },
      });
    } else {
      yield snapshot(model, input, {
        activeBucket: slot,
        formula,
        message: `查找结束：桶 ${slot} 的链上没有 '${op.key}'（链上比较 ${chain.length} 次后到底）`,
        lines: [5],
        counters,
        semantic: { type: 'hash-not-found', key: op.key, slot },
      });
    }
    return;
  }

  if (op.op === 'insert') {
    if (hitIndex >= 0) {
      const node = chain[hitIndex]!;
      yield snapshot(model, input, {
        activeBucket: slot,
        nodeStates: { [node.id]: 'danger' },
        formula,
        message: `'${op.key}' 已存在于桶 ${slot} 的链上：哈希表的键唯一，本次插入被拒绝（表保持不变）`,
        lines: [7],
        counters,
        semantic: { type: 'hash-found', slot, index: hitIndex, key: op.key },
      });
      return;
    }
    const id = `n${model.nodeSeq++}`;
    chain.push({ id, key: op.key });
    counters.writes++;
    yield snapshot(model, input, {
      activeBucket: slot,
      nodeStates: { [id]: 'success' },
      formula,
      message: `'${op.key}' 接入桶 ${slot} 的链尾（链地址法：与已有键共存于同一桶，不冲突换位）`,
      lines: [7],
      counters,
      semantic: { type: 'hash-insert', slot, key: op.key, chainLength: chain.length },
    });
    return;
  }

  // delete
  if (hitIndex >= 0) {
    chain.splice(hitIndex, 1);
    counters.writes++;
    yield snapshot(model, input, {
      activeBucket: slot,
      formula,
      message: `摘除桶 ${slot} 链上第 ${hitIndex + 1} 个节点 '${op.key}'：前驱直接指向后继，其余键不动`,
      lines: [6],
      counters,
      semantic: { type: 'hash-delete', slot, index: hitIndex, key: op.key },
    });
  } else {
    yield snapshot(model, input, {
      activeBucket: slot,
      formula,
      message: `删除结束：桶 ${slot} 的链上没有 '${op.key}'，无事发生`,
      lines: [6],
      counters,
      semantic: { type: 'hash-not-found', key: op.key, slot },
    });
  }
}
