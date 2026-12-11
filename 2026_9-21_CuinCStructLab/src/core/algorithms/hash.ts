/**
 * 哈希表：拉链法与线性探测（教材第 12 章扩展）。
 * 教学假设：关键字为整数，散列函数 H(key) = key mod m。
 */
import { StepRecorder, indexVar, intVar } from '../recorder';
import type { HashState, VizOutcome } from '../types';

export type HashMode = 'chaining' | 'linear';

export function emptyHash(tableSize: number, mode: HashMode): HashState {
  return {
    kind: 'hash',
    mode,
    buckets: Array.from({ length: tableSize }, (_, i) => ({ id: `b${i}`, keys: [] })),
    tableSize,
    count: 0,
    currentBucket: null,
    foundKey: null,
    seq: 1,
  };
}

export function hashOf(key: number, tableSize: number): number {
  if (tableSize <= 0) return 0;
  return ((key % tableSize) + tableSize) % tableSize;
}

function clearFlags(state: HashState): void {
  for (const bucket of state.buckets) delete bucket.flag;
}

/** 纯初始化：把关键字逐个插入（重复关键字忽略） */
export function hashFrom(keys: number[], tableSize: number, mode: HashMode): HashState {
  const state = emptyHash(tableSize, mode);
  for (const key of keys) {
    if (state.buckets.some((b) => b.keys.includes(key))) continue;
    if (mode === 'chaining') {
      state.buckets[hashOf(key, tableSize)]!.keys.push(key);
    } else {
      let idx = hashOf(key, tableSize);
      let probes = 0;
      while (state.buckets[idx]!.keys.length > 0 && probes < tableSize) {
        idx = (idx + 1) % tableSize;
        probes += 1;
      }
      if (state.buckets[idx]!.keys.length === 0) state.buckets[idx]!.keys.push(key);
    }
    state.count += 1;
  }
  return state;
}

function validate(state: HashState): string | null {
  if (state.tableSize <= 0) return '表长必须大于 0。';
  return null;
}

/* ============ 拉链法 ============ */

export function hashChainingInsertSteps(state: HashState, key: number): VizOutcome<HashState> {
  const rec = new StepRecorder<HashState>(state);
  const invalid = validate(state);
  if (invalid !== null) {
    rec.fail('哈希表不合法', invalid, 0);
    return rec.finish();
  }
  const idx = hashOf(key, state.tableSize);
  const chain = state.buckets[idx]!.keys;
  rec.record({
    type: 'info',
    title: `计算 H(${key}) = ${key} mod ${state.tableSize} = ${idx}`,
    description: `先定位到 ${idx} 号桶，再检查桶内链表有没有重复关键字。`,
    variables: [intVar('key', key), indexVar('H(key)', idx)],
    highlight: [`b${idx}`],
    mutate: (s) => {
      clearFlags(s);
      s.currentBucket = idx;
      s.foundKey = null;
      s.buckets[idx]!.flag = 'probing';
    },
  });

  for (let i = 0; i < chain.length; i += 1) {
    const existing = chain[i]!;
    rec.record({
      type: 'compare',
      title: `比较桶内第 ${i + 1} 个关键字：${existing} ${existing === key ? '==' : '≠'} ${key}`,
      description: existing === key ? '关键字已存在，不重复插入。' : '继续沿链向后找。',
      variables: [intVar('key', key), indexVar('H(key)', idx)],
      highlight: [`b${idx}`],
      mutate: (s) => {
        clearFlags(s);
        s.currentBucket = idx;
        s.buckets[idx]!.flag = 'probing';
      },
    });
    if (existing === key) {
      rec.record({
        type: 'info',
        title: `关键字 ${key} 已存在，忽略本次插入`,
        description: '本实现约定哈希表不存重复关键字。',
        mutate: (s) => {
          clearFlags(s);
          s.currentBucket = idx;
          s.foundKey = key;
          s.buckets[idx]!.flag = 'found';
        },
      });
      return rec.finish();
    }
  }

  rec.record({
    type: 'insert',
    title: `把 ${key} 插入 ${idx} 号桶的链尾`,
    description: `拉链法处理冲突：同义词直接挂在同一个桶的链表上。当前装填因子 α = ${state.count} / ${state.tableSize}。`,
    variables: [intVar('key', key), indexVar('H(key)', idx)],
    highlight: [`b${idx}`],
    mutate: (s) => {
      clearFlags(s);
      s.buckets[idx]!.keys = [...s.buckets[idx]!.keys, key];
      s.count += 1;
      s.currentBucket = idx;
      s.foundKey = null;
    },
  });

  return rec.finish();
}

export function hashChainingSearchSteps(state: HashState, key: number): VizOutcome<HashState> {
  const rec = new StepRecorder<HashState>(state);
  const invalid = validate(state);
  if (invalid !== null) {
    rec.fail('哈希表不合法', invalid, 0);
    return rec.finish();
  }
  const idx = hashOf(key, state.tableSize);
  rec.record({
    type: 'info',
    title: `计算 H(${key}) = ${idx}，从 ${idx} 号桶开始找`,
    description: '哈希查找 = 求余定位 + 在桶内短链上顺序比较。',
    variables: [intVar('key', key), indexVar('H(key)', idx)],
    highlight: [`b${idx}`],
    mutate: (s) => {
      clearFlags(s);
      s.currentBucket = idx;
      s.foundKey = null;
      s.buckets[idx]!.flag = 'probing';
    },
  });

  let comparisons = 0;
  for (const existing of state.buckets[idx]!.keys) {
    comparisons += 1;
    const same = existing === key;
    rec.record({
      type: 'compare',
      title: `比较 ${existing} 与 ${key} → ${same ? '命中' : '不相等'}`,
      description: same ? `查找成功，共比较 ${comparisons} 次。` : '沿链继续。',
      variables: [intVar('key', key), indexVar('H(key)', idx), intVar('比较次数', comparisons)],
      highlight: [`b${idx}`],
      mutate: (s) => {
        clearFlags(s);
        s.currentBucket = idx;
        s.buckets[idx]!.flag = 'probing';
      },
    });
    if (same) {
      rec.record({
        type: 'visit',
        title: `找到 ${key}：位于 ${idx} 号桶`,
        description: `平均查找长度取决于链长；α 越小，链越短。`,
        variables: [intVar('key', key), intVar('比较次数', comparisons)],
        highlight: [`b${idx}`],
        mutate: (s) => {
          clearFlags(s);
          s.currentBucket = idx;
          s.foundKey = key;
          s.buckets[idx]!.flag = 'found';
        },
      });
      return rec.finish();
    }
  }

  rec.record({
    type: 'info',
    title: `桶链走完仍未找到 ${key}`,
    description: '查找失败。拉链法的查找失败代价 = 求余 + 整条链的长度。',
    variables: [intVar('key', key), intVar('比较次数', comparisons)],
    mutate: (s) => {
      clearFlags(s);
      s.currentBucket = idx;
      s.foundKey = null;
    },
  });
  return rec.finish();
}

/* ============ 线性探测 ============ */

export function hashLinearInsertSteps(state: HashState, key: number): VizOutcome<HashState> {
  const rec = new StepRecorder<HashState>(state);
  const invalid = validate(state);
  if (invalid !== null) {
    rec.fail('哈希表不合法', invalid, 0);
    return rec.finish();
  }
  if (state.count >= state.tableSize) {
    rec.fail('表已满', '线性探测要求至少留一个空槽，否则探测会死循环。', 0);
    return rec.finish();
  }
  let idx = hashOf(key, state.tableSize);
  const start = idx;
  let probes = 0;
  rec.record({
    type: 'info',
    title: `计算 H(${key}) = ${idx}，准备线性探测`,
    description: '冲突时依次检查 (idx+1) mod m、(idx+2) mod m……直到找到空槽。',
    variables: [intVar('key', key), indexVar('H(key)', idx)],
    highlight: [`b${idx}`],
    mutate: (s) => {
      clearFlags(s);
      s.currentBucket = idx;
      s.foundKey = null;
      s.buckets[idx]!.flag = 'probing';
    },
  });

  for (;;) {
    const bucket = state.buckets[idx]!;
    if (bucket.keys.length === 0) {
      rec.record({
        type: 'insert',
        title: `${idx} 号槽为空：把 ${key} 放在这里`,
        description: `共探测 ${probes + 1} 次。装填因子 α = ${(state.count + 1) / state.tableSize}，α 越大冲突越多。`,
        variables: [intVar('key', key), indexVar('最终位置', idx), intVar('探测次数', probes + 1)],
        highlight: [`b${idx}`],
        mutate: (s) => {
          clearFlags(s);
          s.buckets[idx]!.keys = [key];
          s.count += 1;
          s.currentBucket = idx;
          s.foundKey = null;
        },
      });
      return rec.finish();
    }
    if (bucket.keys[0] === key) {
      rec.record({
        type: 'info',
        title: `${key} 已存在于 ${idx} 号槽，忽略`,
        description: '线性探测中，同一个关键字只会出现在它的探测路径上。',
        mutate: (s) => {
          clearFlags(s);
          s.currentBucket = idx;
          s.foundKey = key;
          s.buckets[idx]!.flag = 'found';
        },
      });
      return rec.finish();
    }

    const next = (idx + 1) % state.tableSize;
    rec.record({
      type: 'compare',
      title: `${idx} 号槽已被 ${bucket.keys[0]} 占用：冲突，探测 ${next} 号槽`,
      description: `这是第 ${probes + 1} 次探测。线性探测容易产生"堆积"：连续占用的槽越来越长。`,
      variables: [intVar('key', key), indexVar('冲突位置', idx), indexVar('下一位置', next)],
      highlight: [`b${idx}`, `b${next}`],
      mutate: (s) => {
        clearFlags(s);
        s.buckets[idx]!.flag = 'collision';
        s.currentBucket = next;
      },
    });
    idx = next;
    probes += 1;
    if (idx === start) {
      rec.fail('表已满', '绕了一圈仍没有空槽。', 0);
      return rec.finish();
    }
  }
}

export function hashLinearSearchSteps(state: HashState, key: number): VizOutcome<HashState> {
  const rec = new StepRecorder<HashState>(state);
  const invalid = validate(state);
  if (invalid !== null) {
    rec.fail('哈希表不合法', invalid, 0);
    return rec.finish();
  }
  let idx = hashOf(key, state.tableSize);
  const start = idx;
  let probes = 0;
  rec.record({
    type: 'info',
    title: `计算 H(${key}) = ${idx}，从这里开始线性探测查找`,
    description: '遇到空槽就可以停止：若 key 存在，它一定在空槽之前。',
    variables: [intVar('key', key), indexVar('H(key)', idx)],
    highlight: [`b${idx}`],
    mutate: (s) => {
      clearFlags(s);
      s.currentBucket = idx;
      s.foundKey = null;
      s.buckets[idx]!.flag = 'probing';
    },
  });

  for (;;) {
    const bucket = state.buckets[idx]!;
    probes += 1;
    if (bucket.keys.length === 0) {
      rec.record({
        type: 'info',
        title: `${idx} 号槽为空：${key} 不在表中`,
        description: `探测 ${probes} 次后遇到空槽，查找失败。删除时必须留"删除标记"，否则空槽会错误地截断探测链。`,
        variables: [intVar('key', key), intVar('探测次数', probes)],
        mutate: (s) => {
          clearFlags(s);
          s.currentBucket = idx;
          s.foundKey = null;
        },
      });
      return rec.finish();
    }
    const existing = bucket.keys[0]!;
    const same = existing === key;
    rec.record({
      type: 'compare',
      title: `检查 ${idx} 号槽：${existing} ${same ? '==' : '≠'} ${key}`,
      description: same ? `查找成功，探测 ${probes} 次。` : '不相等，继续探测下一个槽。',
      variables: [intVar('key', key), intVar('探测次数', probes)],
      highlight: [`b${idx}`],
      mutate: (s) => {
        clearFlags(s);
        s.buckets[idx]!.flag = same ? 'found' : 'probing';
        s.currentBucket = idx;
        s.foundKey = same ? key : null;
      },
    });
    if (same) return rec.finish();
    idx = (idx + 1) % state.tableSize;
    if (idx === start) {
      rec.record({
        type: 'info',
        title: '绕表一圈仍未找到',
        description: '表已满且不存在该关键字。',
        mutate: (s) => {
          clearFlags(s);
          s.foundKey = null;
        },
      });
      return rec.finish();
    }
  }
}

export function hashLoadFactor(state: HashState): number {
  return state.tableSize === 0 ? 0 : state.count / state.tableSize;
}
