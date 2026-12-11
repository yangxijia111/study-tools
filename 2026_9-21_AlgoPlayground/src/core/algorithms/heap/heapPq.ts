/**
 * 堆 / 优先队列（大顶堆，数组存储的完全二叉树）：
 * 建堆（Floyd 自底向上下沉）+ 单操作 insert（入尾上滤）/ extract（取顶下滤）/ peek。
 * 双视图帧：完全二叉树布局 + 数组条带（下标即存储位置）。
 */
import type { HeapInput } from '../../registry';
import type { ElementState, HeapFrame } from '../../step/frame';
import type { VizStep } from '../../step/step';
import type { StepSemantic } from '../../step/semantic';

/** 堆伪代码：
 * 0  procedure buildHeap(a)              // Floyd 建堆
 * 1    for i ← ⌊n/2⌋−1 downto 0 do siftDown(a, i)
 * 2  procedure insert(a, v)              // 上滤
 * 3    a[末尾] ← v；i ← 末尾
 * 4    while i > 0 且 a[parent(i)] < a[i] do 交换(i, parent(i))；i ← parent(i)
 * 5  procedure extractMax(a)             // 下滤
 * 6    顶 ← a[0]；a[0] ← a[末尾]；删除末尾
 * 7    i ← 0；while 孩子更大 do 交换(i, 较大孩子)；i ← 较大孩子
 * 8    return 顶
 * 9  procedure peek(a) return a[0]       // 只看不取
 */

const parent = (i: number): number => Math.floor((i - 1) / 2);
const left = (i: number): number => 2 * i + 1;
const right = (i: number): number => 2 * i + 2;

interface HeapModel {
  values: number[];
  size: number;
}

function snapshot(
  model: HeapModel,
  opts: {
    comparing?: [number, number] | null;
    swapping?: [number, number] | null;
    states?: Record<number, ElementState>;
    spotlight?: number | null;
    message: string;
    lines: number[];
    counters: Record<string, number>;
    semantic?: StepSemantic;
  },
): VizStep {
  const frame: HeapFrame = {
    kind: 'heap',
    values: [...model.values],
    size: model.size,
    comparing: opts.comparing ?? null,
    swapping: opts.swapping ?? null,
    states: { ...(opts.states ?? {}) },
    spotlight: opts.spotlight ?? null,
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

export function* heapPqGen(input: HeapInput): Generator<VizStep, void, void> {
  const model: HeapModel = { values: [...input.initial], size: input.initial.length };
  const counters = { comparisons: 0, swaps: 0 };

  yield snapshot(model, {
    message: `初始数组 [${model.values.join(', ')}]：还不是堆——父节点不一定 ≥ 子节点。先自底向上建大顶堆`,
    lines: [0],
    counters,
  });

  /**
   * 交换数组两个位置（计数 + 帧 + 语义）。
   * 调用约定：i 为子索引、j 为父索引（sift-up 传 (i, parent(i))，sift-down 传 (largest, i)），
   * 因此 vi 是子值、vj 是父值——消息与 semantic 的 parent/child 值不可写反。
   */
  function* swapEmit(i: number, j: number, phase: 'sift-up' | 'sift-down'): Generator<VizStep, void, void> {
    const vi = model.values[i]!;
    const vj = model.values[j]!;
    counters.swaps++;
    const t = model.values[i]!;
    model.values[i] = model.values[j]!;
    model.values[j] = t;
    yield snapshot(model, {
      swapping: [i, j],
      states: { [i]: 'active', [j]: 'active' },
      message: `子节点 ${vi} 比父节点 ${vj} 大，违反大顶堆：交换 a[${i}] 与 a[${j}]，继续${phase === 'sift-up' ? '向上' : '向下'}检查`,
      lines: phase === 'sift-up' ? [4] : [7],
      counters,
      semantic: { type: 'heap-swap', parent: j, child: i, parentValue: vj, childValue: vi, phase },
    });
  }

  /** 下沉：节点与较大孩子比较，子大则交换（建堆与取顶共用） */
  function* siftDown(i: number, phase: 'build' | 'sift-down'): Generator<VizStep, void, void> {
    while (true) {
      const l = left(i);
      const r = right(i);
      let largest = i;
      if (l < model.size) {
        counters.comparisons++;
        yield snapshot(model, {
          comparing: [i, l],
          states: { [i]: 'special' },
          message: `比较父 a[${i}]=${model.values[i]} 与左孩子 a[${l}]=${model.values[l]}`,
          lines: [1],
          counters,
          semantic: {
            type: 'heap-compare',
            parent: i,
            child: l,
            parentValue: model.values[i]!,
            childValue: model.values[l]!,
            phase: 'sift-down',
            // swap 语义 = 这一步的赢家是否会变成 l（largest 此刻还是 i）
            swap: model.values[l]! > model.values[largest]!,
          },
        });
        if (model.values[l]! > model.values[largest]!) largest = l;
      }
      if (r < model.size) {
        counters.comparisons++;
        yield snapshot(model, {
          comparing: [i, r],
          states: { [i]: 'special' },
          message: `比较父 a[${i}]=${model.values[i]} 与右孩子 a[${r}]=${model.values[r]}`,
          lines: [1],
          counters,
          semantic: {
            type: 'heap-compare',
            parent: i,
            child: r,
            parentValue: model.values[i]!,
            childValue: model.values[r]!,
            phase: 'sift-down',
            // 右孩子是否引发交换取决于它是否成为两个孩子中的较大者（largest 可能已是左孩子），
            // 只比父大会在「左 > 右 > 父」时误报 swap:true（实际交换发生在父与左孩子之间）
            swap: model.values[r]! > model.values[largest]!,
          },
        });
        if (model.values[r]! > model.values[largest]!) largest = r;
      }
      if (largest === i) {
        yield snapshot(model, {
          states: { [i]: 'success' },
          message: `父节点 a[${i}]=${model.values[i]} 不小于任何孩子：堆性质在此处满足，下沉结束`,
          lines: phase === 'build' ? [1] : [7],
          counters,
        });
        return;
      }
      yield* swapEmit(largest, i, 'sift-down');
      i = largest;
    }
  }

  // ---- 建堆：从最后一个内部节点起逐个下沉 ----
  for (let i = Math.floor(model.size / 2) - 1; i >= 0; i--) {
    yield snapshot(model, {
      states: { [i]: 'special' },
      message: `建堆：对子树根 a[${i}]=${model.values[i]} 执行下沉（Floyd 自底向上，从最后一个内部节点开始）`,
      lines: [1],
      counters,
    });
    yield* siftDown(i, 'build');
  }

  const isMaxHeap = (vals: number[]): boolean => {
    for (let i = 1; i < vals.length; i++) if (vals[i]! > vals[parent(i)]!) return false;
    return true;
  };
  if (!isMaxHeap(model.values)) throw new Error('建堆失败：结果不满足大顶堆性质（实现缺陷）');
  yield snapshot(model, {
    message: `大顶堆建成 [${model.values.join(', ')}]：每个父节点 ≥ 它的孩子，a[0]=${model.values[0]} 是当前最大值`,
    lines: [0],
    counters,
  });

  const op = input.operation;

  if (op.op === 'peek') {
    yield snapshot(model, {
      spotlight: 0,
      states: { 0: 'success' },
      message: `peek：堆顶 a[0]=${model.values[0]} 就是最大值（大顶堆性质保证），只查看、不取出，堆不变`,
      lines: [9],
      counters,
      semantic: { type: 'heap-peek', value: model.values[0]! },
    });
    return;
  }

  if (op.op === 'insert') {
    model.values.push(op.value);
    model.size++;
    let i = model.size - 1;
    yield snapshot(model, {
      spotlight: i,
      states: { [i]: 'active' },
      message: `插入 ${op.value}：先放到堆尾 a[${i}]（保持完全二叉树形态），再上滤恢复堆性质`,
      lines: [3],
      counters,
      semantic: { type: 'heap-insert', value: op.value, index: i },
    });
    while (i > 0) {
      const p = parent(i);
      counters.comparisons++;
      const needSwap = model.values[p]! < model.values[i]!;
      yield snapshot(model, {
        comparing: [p, i],
        states: { [i]: 'active' },
        message: `上滤比较：新元素 a[${i}]=${model.values[i]} 与父节点 a[${p}]=${model.values[p]}${needSwap ? '——子更大，需要交换' : '——父不小于子，堆性质已满足'}`,
        lines: [4],
        counters,
        semantic: {
          type: 'heap-compare',
          parent: p,
          child: i,
          parentValue: model.values[p]!,
          childValue: model.values[i]!,
          phase: 'sift-up',
          swap: needSwap,
        },
      });
      if (!needSwap) break;
      yield* swapEmit(i, p, 'sift-up');
      i = p;
    }
    if (i === 0 || model.values[parent(i)]! >= model.values[i]!) {
      yield snapshot(model, {
        states: { [i]: 'success' },
        message: `插入完成：[${model.values.join(', ')}] 重新满足大顶堆（新元素至多上滤到根即停）`,
        lines: [4],
        counters,
      });
    }
    return;
  }

  // ---- extract：取堆顶 + 尾补顶 + 下滤 ----
  const top = model.values[0]!;
  const last = model.values.pop()!;
  model.size--;
  yield snapshot(model, {
    spotlight: 0,
    message:
      model.size > 0
        ? `取出堆顶 ${top}（当前最大值）。把堆尾 ${last} 补到 a[0]，堆长度减一，再从根下滤恢复堆性质`
        : `取出堆顶 ${top}（当前最大值）：这是堆中唯一元素，取出后堆为空`,
    lines: [6],
    counters,
    semantic: { type: 'heap-extract', value: top },
  });
  if (model.size > 0) {
    model.values[0] = last;
    yield* siftDown(0, 'sift-down');
    yield snapshot(model, {
      states: { 0: 'success' },
      message: `取出 ${top} 完成，剩余 [${model.values.join(', ')}] 仍是大顶堆：堆顶 a[0]=${model.values[0]} 是新的最大值`,
      lines: [8],
      counters,
    });
  } else {
    yield snapshot(model, {
      message: `取出 ${top} 完成，堆已空（长度 0）：下一次 insert 将从新根开始`,
      lines: [8],
      counters,
    });
  }
}
