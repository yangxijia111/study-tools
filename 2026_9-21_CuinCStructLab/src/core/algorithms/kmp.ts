/**
 * 串模式匹配：BF 与 KMP（含 next / nextval 构造）。
 * 返回 Step<StringState> 供可视化实验室与课程动画使用。
 */
import type { StringState, VizOutcome } from '../types';
import { StepRecorder, indexVar } from '../recorder';

/** next[i] = p[0..i-1] 的最长相等前后缀长度，next[0] = -1 */
export function buildNext(pattern: string): number[] {
  const m = pattern.length;
  const next = new Array<number>(m).fill(0);
  if (m === 0) return next;
  next[0] = -1;
  let i = 0;
  let j = -1;
  while (i < m - 1) {
    if (j === -1 || pattern[i] === pattern[j]) {
      i += 1;
      j += 1;
      next[i] = j;
    } else {
      j = next[j]!;
    }
  }
  return next;
}

/** nextval：相同字符不再重复回退 */
export function buildNextval(pattern: string): number[] {
  const next = buildNext(pattern);
  const nextval = next.slice();
  for (let i = 1; i < pattern.length; i += 1) {
    if (pattern[i] === pattern[nextval[i]!]) {
      nextval[i] = nextval[nextval[i]!]!;
    }
  }
  return nextval;
}

function initialState(text: string, pattern: string, algorithm: 'BF' | 'KMP', next: number[]): StringState {
  return {
    kind: 'string',
    text,
    pattern,
    textIndex: 0,
    patternIndex: 0,
    matched: 0,
    next,
    phase: 'idle',
    foundAt: null,
    algorithm,
    seq: 1,
  };
}

function variables(i: number, j: number): ReturnType<typeof indexVar>[] {
  return [indexVar('i', i), indexVar('j', j)];
}

/** BF 朴素匹配：失配时 i 回退到 i-j+1，j 归零 */
export function bfSearchSteps(text: string, pattern: string): VizOutcome<StringState> {
  const n = text.length;
  const m = pattern.length;
  const rec = new StepRecorder<StringState>(initialState(text, pattern, 'BF', []));
  if (m === 0) {
    rec.fail('模式串为空', '空串约定匹配位置 0，但不能作为搜索模式。');
    return rec.finish();
  }
  rec.record({
    type: 'init',
    title: 'BF 开始：i=0, j=0',
    description: `主串长度 ${n}，模式串长度 ${m}。逐位对齐比较，失配就整体右移一位。`,
    beginnerNote: 'BF 不利用已经比较过的信息，每次失配都从头再来。',
    codeLine: 6,
    variables: variables(0, 0),
  });
  let i = 0;
  let j = 0;
  let comparisons = 0;
  while (i < n && j < m) {
    comparisons += 1;
    const same = text[i] === pattern[j];
    rec.record({
      type: 'compare',
      title: `比较 s[${i}]='${text[i]}' 与 p[${j}]='${pattern[j]}' → ${same ? '相等' : '失配'}`,
      description: same
        ? `成功匹配第 ${j + 1} 个字符，i、j 同时后移。`
        : `失配：主串指针回退到 i-j+1=${i - j + 1}，模式串指针 j 归零。`,
      codeLine: 8,
      variables: variables(i, j),
      metrics: { comparisons, swaps: 0 },
      mutate: (s) => {
        s.textIndex = i;
        s.patternIndex = j;
        s.matched = same ? j + 1 : j;
        s.phase = same ? 'compare' : 'mismatch';
      },
    });
    if (same) {
      i += 1;
      j += 1;
      if (j === m) {
        rec.record({
          type: 'visit',
          title: `匹配成功：位置 ${i - m}`,
          description: `模式串完整出现于主串下标 ${i - m}。最坏时间复杂度 O(n×m)。`,
          codeLine: 11,
          variables: variables(i, j),
          metrics: { comparisons, swaps: 0 },
          mutate: (s) => {
            s.phase = 'found';
            s.foundAt = i - m;
            s.textIndex = i - m;
            s.patternIndex = 0;
            s.matched = m;
          },
        });
        return rec.finish();
      }
    } else {
      i = i - j + 1;
      j = 0;
      rec.record({
        type: 'move',
        title: `模式串右移一位：i=${i}, j=0`,
        description: 'BF 丢弃已匹配信息，从主串下一个起点重新比较。',
        codeLine: 9,
        variables: variables(i, j),
        metrics: { comparisons, swaps: 0 },
        mutate: (s) => {
          s.textIndex = i;
          s.patternIndex = 0;
          s.matched = 0;
          s.phase = 'idle';
        },
      });
    }
  }
  rec.record({
    type: 'error',
    title: '未找到模式串',
    description: `扫描完主串仍未完整匹配，返回 -1。共比较 ${comparisons} 次。`,
    codeLine: 11,
    variables: variables(i, j),
    metrics: { comparisons, swaps: 0 },
    mutate: (s) => {
      s.phase = 'idle';
      s.foundAt = null;
    },
  });
  return rec.finish();
}

/** KMP：主串指针不回退，失配时 j = next[j] */
export function kmpSearchSteps(text: string, pattern: string, useNextval = false): VizOutcome<StringState> {
  const n = text.length;
  const m = pattern.length;
  const next = useNextval ? buildNextval(pattern) : buildNext(pattern);
  const rec = new StepRecorder<StringState>(initialState(text, pattern, 'KMP', next));
  if (m === 0) {
    rec.fail('模式串为空', '空串不能作为搜索模式。');
    return rec.finish();
  }
  rec.record({
    type: 'init',
    title: useNextval ? 'KMP 开始：使用 nextval' : 'KMP 开始：先构造 next',
    description: `next = [${next.join(', ')}]。失配时 i 不动，j 回退到 next[j]。`,
    beginnerNote: 'next[j] 表示“已匹配前缀中，最长的相等前后缀长度”，它告诉模式串可以滑多远。',
    codeLine: 30,
    variables: variables(0, 0),
  });
  let i = 0;
  let j = 0;
  let comparisons = 0;
  while (i < n && j < m) {
    comparisons += 1;
    const same = text[i] === pattern[j];
    if (same) {
      i += 1;
      j += 1;
      rec.record({
        type: 'compare',
        title: `比较 s[${i - 1}]='${text[i - 1]}' 与 p[${j - 1}]='${pattern[j - 1]}' → 相等`,
        description: `匹配长度增加到 ${j}。继续比较下一个字符。`,
        codeLine: 38,
        variables: variables(i, j),
        metrics: { comparisons, swaps: 0 },
        mutate: (s) => {
          s.textIndex = i - 1;
          s.patternIndex = j - 1;
          s.matched = j;
          s.phase = 'compare';
        },
      });
      if (j === m) {
        rec.record({
          type: 'visit',
          title: `匹配成功：位置 ${i - m}`,
          description: `模式串完整匹配。KMP 总时间 O(n+m)，主串指针从未回退。`,
          codeLine: 44,
          variables: variables(i, j),
          metrics: { comparisons, swaps: 0 },
          mutate: (s) => {
            s.phase = 'found';
            s.foundAt = i - m;
            s.textIndex = i - m;
            s.patternIndex = 0;
            s.matched = m;
          },
        });
        return rec.finish();
      }
    } else {
      const fallback = next[j]!;
      rec.record({
        type: 'compare',
        title: `比较 s[${i}]='${text[i]}' 与 p[${j}]='${pattern[j]}' → 失配`,
        description: `j = next[${j}] = ${fallback}；i 保持 ${i} 不变。`,
        codeLine: 41,
        variables: variables(i, j),
        metrics: { comparisons, swaps: 0 },
        mutate: (s) => {
          s.textIndex = i;
          s.patternIndex = j;
          s.matched = j;
          s.phase = 'mismatch';
        },
      });
      if (fallback === -1) {
        i += 1;
        j = 0;
        rec.record({
          type: 'move',
          title: `next 回退到 -1：i 前进到 ${i}`,
          description: '模式串第一个字符也失配，主串指针前移一位，模式串从头开始。',
          codeLine: 38,
          variables: variables(i, j),
          metrics: { comparisons, swaps: 0 },
          mutate: (s) => {
            s.textIndex = i;
            s.patternIndex = 0;
            s.matched = 0;
            s.phase = 'idle';
          },
        });
      } else {
        j = fallback;
        rec.record({
          type: 'move',
          title: `模式串右滑：j=${j}，i 仍为 ${i}`,
          description: `已匹配前缀 "..." 的后缀与前缀重合，直接从 j=${j} 继续，不必重扫主串。`,
          codeLine: 41,
          variables: variables(i, j),
          metrics: { comparisons, swaps: 0 },
          mutate: (s) => {
            s.textIndex = i;
            s.patternIndex = j;
            s.matched = j;
            s.phase = 'idle';
          },
        });
      }
    }
  }
  rec.record({
    type: 'error',
    title: '未找到模式串',
    description: `KMP 扫描结束，返回 -1。共比较 ${comparisons} 次，仍为 O(n+m)。`,
    codeLine: 44,
    variables: variables(i, j),
    metrics: { comparisons, swaps: 0 },
    mutate: (s) => {
      s.phase = 'idle';
      s.foundAt = null;
    },
  });
  return rec.finish();
}

/** 纯函数版本：返回首次出现下标，未找到 -1 */
export function kmpSearchDirect(text: string, pattern: string): number {
  if (pattern.length === 0) return 0;
  const next = buildNext(pattern);
  let i = 0;
  let j = 0;
  while (i < text.length && j < pattern.length) {
    if (j === -1 || text[i] === pattern[j]) {
      i += 1;
      j += 1;
    } else {
      j = next[j]!;
    }
  }
  return j === pattern.length ? i - pattern.length : -1;
}

/** 供界面展示的 next/nextval 表 */
export function nextTable(pattern: string): { next: number[]; nextval: number[] } {
  return { next: buildNext(pattern), nextval: buildNextval(pattern) };
}
