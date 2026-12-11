/**
 * 哈希分类注册条目：哈希表（链地址法）。
 */
import type { AlgorithmEntry, AlgorithmInput, HashInput } from '../../registry';
import { hashTableGen } from './hashTable';

/** 键仅限小写字母（保证哈希确定且展示友好） */
const KEY_RE = /^[a-z]+$/;

function keyError(key: string, what: string): string | null {
  if (!KEY_RE.test(key)) return `${what}只能由小写字母组成`;
  if (key.length < 1 || key.length > 6) return `${what}长度必须在 1–6 之间`;
  return null;
}

export function validateHashInput(input: AlgorithmInput): string | null {
  if (input.type !== 'hash') return '输入类型错误';
  if (!Number.isInteger(input.buckets) || input.buckets < 4 || input.buckets > 8) {
    return '桶数量必须在 4–8 之间';
  }
  if (input.initial.length > 12) return '初始键最多 12 个';
  for (const k of input.initial) {
    const err = keyError(k, `初始键 '${k}'`);
    if (err) return err;
  }
  const dup = input.initial.find((k, i) => input.initial.indexOf(k) !== i);
  if (dup !== undefined) return `初始键存在重复：'${dup}'（哈希表的键唯一）`;
  const opErr = keyError(input.operation.key, '操作键');
  if (opErr) return opErr;
  return null;
}

const entry: AlgorithmEntry = {
  meta: {
    id: 'hash-table',
    name: '哈希表（链地址法）',
    enName: 'Hash Table (Separate Chaining)',
    category: 'hash',
    purpose: '用哈希函数把键直接映射到存储位置，实现平均 O(1) 的插入、查找与删除——Map/Set/数据库索引的底层结构。',
    coreIdea:
      'h(k) = 键的字符码之和 mod 桶数，一步算出键属于哪个桶；不同键可能映射到同一桶（哈希冲突），链地址法把冲突的键挂成一条链，操作在链上顺序进行。哈希计算摊平了「找位置」的成本，链长取决于装填程度。',
    timeComplexity: '平均 O(1)，最坏 O(n)（全部冲突挂一条链）',
    spaceComplexity: 'O(n)',
    pseudocode: [
      'procedure hashOp(T, k, m, op)',
      '  i ← (Σ k 的字符码) mod m      // 哈希函数定位槽位',
      '  p ← T[i] 的链表头',
      '  while p ≠ null 且 p.key ≠ k do // 沿链逐个比较',
      '    p ← p.next',
      '  if op = search then return 找到 / 未找到',
      '  if op = delete then 摘除该节点',
      '  if op = insert then 新节点接入链尾 // 链地址法：冲突不换桶，挂链上',
      'end procedure',
    ],
  },
  defaultInput: {
    type: 'hash',
    buckets: 8,
    initial: ['cat', 'dog', 'bird', 'fish', 'cow'],
    operation: { op: 'insert', key: 'act' },
  },
  validate: validateHashInput,
  run: (input) => {
    // validate 已保证 type === 'hash'；错配输入不可达，真到达时显式报错而非静默产出错误可视化
    if (input.type !== 'hash') throw new Error('hash-table 条目收到非哈希输入');
    return hashTableGen(input as HashInput);
  },
};

export default [entry];
