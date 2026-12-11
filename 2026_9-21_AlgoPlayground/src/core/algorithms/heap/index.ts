/**
 * 堆分类注册条目：堆 / 优先队列（大顶堆）。
 */
import type { AlgorithmEntry, AlgorithmInput, HeapInput } from '../../registry';
import { heapPqGen } from './heapPq';

export function validateHeapInput(input: AlgorithmInput): string | null {
  if (input.type !== 'heap') return '输入类型错误';
  if (input.initial.length < 1 || input.initial.length > 15) return '数组长度必须在 1–15 之间';
  for (const v of input.initial) {
    if (!Number.isInteger(v) || v < 1 || v > 99) return '元素值必须是 1–99 的整数';
  }
  if (input.operation.op === 'insert') {
    const v = input.operation.value;
    if (!Number.isInteger(v) || v < 1 || v > 99) return '插入值必须是 1–99 的整数';
  }
  if (input.operation.op !== 'insert' && input.initial.length === 0) return '空堆不能执行该操作';
  return null;
}

const entry: AlgorithmEntry = {
  meta: {
    id: 'heap-pq',
    name: '堆 / 优先队列',
    enName: 'Heap / Priority Queue',
    category: 'tree',
    purpose: '随时快速取出最大（或最小）元素的结构：优先队列、Top-K、任务调度的底层。',
    coreIdea:
      '大顶堆是存储在数组里的完全二叉树：a[parent(i)] ≥ a[i] 保证堆顶恒为最大值。插入把新元素放到堆尾再「上滤」；取出堆顶后用堆尾补位再「下滤」；建堆用 Floyd 自底向上逐个下沉，O(n) 完成。堆排序正是反复「取顶 + 下滤」。',
    timeComplexity: '建堆 O(n)；插入/取出 O(log n)；peek O(1)',
    spaceComplexity: 'O(n)（原地数组）',
    pseudocode: [
      'procedure buildHeap(a)              // Floyd 建堆',
      '  for i ← ⌊n/2⌋−1 downto 0 do siftDown(a, i)',
      'procedure insert(a, v)              // 上滤',
      '  a[末尾] ← v；i ← 末尾',
      '  while i > 0 且 a[parent(i)] < a[i] do 交换(i, parent(i))；i ← parent(i)',
      'procedure extractMax(a)             // 下滤',
      '  顶 ← a[0]；a[0] ← a[末尾]；删除末尾',
      '  i ← 0；while 孩子更大 do 交换(i, 较大孩子)；i ← 较大孩子',
      '  return 顶',
      'procedure peek(a) return a[0]       // 只看不取',
    ],
  },
  defaultInput: {
    type: 'heap',
    initial: [3, 9, 5, 1, 7, 2],
    operation: { op: 'insert', value: 8 },
  },
  validate: validateHeapInput,
  run: (input) => {
    // validate 已保证 type === 'heap'；错配输入不可达，真到达时显式报错
    if (input.type !== 'heap') throw new Error('heap-pq 条目收到非堆输入');
    return heapPqGen(input as HeapInput);
  },
};

export default [entry];
