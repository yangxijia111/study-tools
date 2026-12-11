/**
 * P13 分支补强测试：Share v1/v2 新类型编解码、Predict 新语义出题、生成器边界分支。
 * 目标：把 core 分支覆盖率拉回 ≥90% 门槛（v1 解码与 v2 非法分支是主要缺口）。
 */
import { describe, expect, it } from 'vitest';
import { registerAll, getAlgorithm } from '../registry';
import { allEntries } from '../algorithms';
import { collectSteps } from '../step/step';
import type { AlgorithmInput, HashInput, HeapInput, UnionFindInput } from '../registry';
import { buildShareQuery, parseShareQuery, encodeInput } from './url';
import { generatePredictQuestion } from '../predict/engine';

registerAll(allEntries);

const run = (id: string, input: AlgorithmInput) => collectSteps(getAlgorithm(id)!.run(input));

// ---------------------------------------------------------------------------
// Share v1（新类型）+ v2 非法分支
// ---------------------------------------------------------------------------

describe('Share：P13 新类型 v1 编解码', () => {
  it('hash：v1 参数 roundtrip', () => {
    const input: HashInput = { type: 'hash', buckets: 6, initial: ['cat', 'dog'], operation: { op: 'delete', key: 'cat' } };
    const query = encodeInput(input);
    const parsed = parseShareQuery('hash', query, { algorithmId: 'hash-table' });
    expect(parsed?.input).toEqual(input);
  });

  it('hash v1 非法：桶数越界 / 操作类型未知 / 缺操作 → null；大写键由 validate 把关', () => {
    expect(parseShareQuery('hash', 'bk=9&i=cat&op=insert:dog', {})).toBeNull();
    expect(parseShareQuery('hash', 'bk=8&i=cat&op=touch:dog', {})).toBeNull();
    expect(parseShareQuery('hash', 'bk=8&i=cat', {})).toBeNull();
    // v1 解码是「候选输入」层：形态合法但内容非法的留给 entry.validate 复核
    const loose = parseShareQuery('hash', 'bk=8&i=CAT&op=insert:dog', {});
    expect(loose).not.toBeNull();
    expect(getAlgorithm('hash-table')!.validate(loose!.input)).toContain('小写字母');
  });

  it('heap：v1 参数 roundtrip（insert / extract / peek）', () => {
    const ins: HeapInput = { type: 'heap', initial: [3, 9, 1], operation: { op: 'insert', value: 7 } };
    expect(parseShareQuery('heap', encodeInput(ins), {})?.input).toEqual(ins);
    const ex: HeapInput = { type: 'heap', initial: [5, 2], operation: { op: 'extract' } };
    expect(parseShareQuery('heap', encodeInput(ex), {})?.input).toEqual(ex);
    const pk: HeapInput = { type: 'heap', initial: [4], operation: { op: 'peek' } };
    expect(parseShareQuery('heap', encodeInput(pk), {})?.input).toEqual(pk);
    expect(parseShareQuery('heap', 'a=1,2&op=drop', {})).toBeNull();
    expect(parseShareQuery('heap', 'a=1,2&op=insert:0', {})).toBeNull();
  });

  it('unionfind：v1 参数 roundtrip 与非法分支', () => {
    const input: UnionFindInput = { type: 'unionfind', n: 4, operations: [{ op: 'union', a: 1, b: 2 }, { op: 'find', a: 3 }] };
    expect(parseShareQuery('unionfind', encodeInput(input), {})?.input).toEqual(input);
    expect(parseShareQuery('unionfind', 'n=4&ops=u:9,1', {})).toBeNull();
    expect(parseShareQuery('unionfind', 'n=4&ops=f:0', {})).toBeNull();
    expect(parseShareQuery('unionfind', 'n=4&ops=x:1', {})).toBeNull();
    expect(parseShareQuery('unionfind', 'n=4', {})).toBeNull();
  });

  it('dp 双序列：v1 roundtrip 与非法（非小写、超长）', () => {
    const q = 'k=lcs&sa=abcde&sb=ace';
    expect(parseShareQuery('dp', q, { algorithmId: 'lcs' })?.input).toEqual({ type: 'dp', kind: 'lcs', a: 'abcde', b: 'ace' });
    expect(parseShareQuery('dp', 'k=edit-distance&sa=ab1&sb=ab', {})).toBeNull();
    expect(parseShareQuery('dp', 'k=lcs&sa=a&sb=ab', {})).toBeNull();
    expect(parseShareQuery('dp', 'k=unknown&sa=ab&sb=ab', {})).toBeNull();
  });
});

describe('Share：P13 新类型 v2 非法分支', () => {
  const tryV2 = (payload: unknown, type: AlgorithmInput['type']): boolean =>
    parseShareQuery(type, `v=2&d=${btoa(unescape(encodeURIComponent(JSON.stringify({ v: 2, algo: 'x', in: payload }))))}`, {}) !== null;

  it('hsh/hep/uf/dpl/dpe：字段非法一律 null', () => {
    expect(tryV2({ t: 'hsh', bk: 9, i: ['cat'], op: 'insert:cat' }, 'hash')).toBe(false);
    expect(tryV2({ t: 'hsh', bk: 8, i: ['cat', 'cat'], op: 'insert:cat' }, 'hash')).toBe(false);
    expect(tryV2({ t: 'hsh', bk: 8, i: ['cat'], op: 'push:cat' }, 'hash')).toBe(false);
    expect(tryV2({ t: 'hep', a: [0], op: 'insert:5' }, 'heap')).toBe(false);
    expect(tryV2({ t: 'hep', a: [1, 2], op: 'insert:x' }, 'heap')).toBe(false);
    expect(tryV2({ t: 'hep', a: [1, 2], op: 'drop' }, 'heap')).toBe(false);
    expect(tryV2({ t: 'uf', n: 1, ops: ['u:1,2'] }, 'unionfind')).toBe(false);
    expect(tryV2({ t: 'uf', n: 4, ops: [] }, 'unionfind')).toBe(false);
    expect(tryV2({ t: 'uf', n: 4, ops: ['z:1'] }, 'unionfind')).toBe(false);
    expect(tryV2({ t: 'dpl', a: 'AB', b: 'ab' }, 'dp')).toBe(false);
    expect(tryV2({ t: 'dpe', a: 'ab', b: 'a' }, 'dp')).toBe(false);
    expect(tryV2({ t: 'dpl', a: 'ab' }, 'dp')).toBe(false);
  });

  it('新类型 v2 合法 roundtrip（与 v1 深等）', () => {
    for (const [id, input] of [
      ['hash-table', getAlgorithm('hash-table')!.defaultInput],
      ['heap-pq', getAlgorithm('heap-pq')!.defaultInput],
      ['union-find', getAlgorithm('union-find')!.defaultInput],
      ['lcs', getAlgorithm('lcs')!.defaultInput],
      ['edit-distance', getAlgorithm('edit-distance')!.defaultInput],
    ] as const) {
      const entry = getAlgorithm(id)!;
      const q = buildShareQuery(input, { algorithmId: id });
      const parsed = parseShareQuery(input.type, q, { algorithmId: id });
      expect(parsed?.input, id).toEqual(input);
      expect(entry.validate(parsed!.input)).toBeNull();
    }
  });
});

// ---------------------------------------------------------------------------
// Predict：P13 新语义出题
// ---------------------------------------------------------------------------

describe('Predict：P13 新语义', () => {
  it('hash：hash-slot / hash-probe / hash-insert 出题且答案取自语义（链长足够时）', () => {
    // 插入运行：'tac' 是 cat/act 的 anagram（字符和同为 312 → 桶 0），链上逐键比较后尾接
    const steps = run('hash-table', {
      type: 'hash',
      buckets: 8,
      initial: ['cat', 'act'],
      operation: { op: 'insert', key: 'tac' },
    });
    const kinds = new Set<string>();
    for (let i = 0; i + 1 < steps.length; i++) {
      const s = steps[i + 1]!.semantic;
      if (!s) continue;
      const q = generatePredictQuestion(steps, i);
      if (s.type === 'hash-slot' && q) {
        expect(q.options[q.answerIndex]).toBe(String(s.slot));
        kinds.add(q.kind);
      }
      if (s.type === 'hash-probe' && q) {
        expect(q.options[q.answerIndex]).toBe(s.key);
        kinds.add(q.kind);
      }
      if (s.type === 'hash-insert' && q) {
        expect(q.options[q.answerIndex]).toBe(String(s.slot));
        kinds.add(q.kind);
      }
    }
    expect(kinds.size).toBeGreaterThanOrEqual(3);
    // 单元素链的 probe 干扰项不足 → 合法地不出题（返回 null）
    const short = run('hash-table', { type: 'hash', buckets: 8, initial: ['cat'], operation: { op: 'search', key: 'act' } });
    const idx = short.findIndex((s) => s.semantic?.type === 'hash-probe');
    expect(idx).toBeGreaterThan(0);
    expect(generatePredictQuestion(short, idx - 1)).toBeNull();
  });

  it('heap：heap-compare / heap-swap / heap-insert / heap-extract 出题', () => {
    const steps = run('heap-pq', { type: 'heap', initial: [3, 9, 5, 1, 7, 2], operation: { op: 'extract' } });
    let compareQ = 0;
    for (let i = 0; i + 1 < steps.length; i++) {
      const s = steps[i + 1]!.semantic;
      if (!s) continue;
      if (s.type === 'heap-compare' || s.type === 'heap-swap') {
        const q = generatePredictQuestion(steps, i)!;
        expect(q.options[q.answerIndex]).toBe(`a[${s.parent}] 与 a[${s.child}]`);
        compareQ++;
      }
      if (s.type === 'heap-extract') {
        const q = generatePredictQuestion(steps, i)!;
        expect(q.options[q.answerIndex]).toBe(String(s.value));
      }
    }
    expect(compareQ).toBeGreaterThanOrEqual(2);
  });

  it('union-find：uf-find-step / uf-root / uf-union 出题（干扰项不足时合法 null）', () => {
    const steps = run('union-find', getAlgorithm('union-find')!.defaultInput);
    let rootQ = 0;
    for (let i = 0; i + 1 < steps.length; i++) {
      const s = steps[i + 1]!.semantic;
      if (!s) continue;
      const q = generatePredictQuestion(steps, i);
      if (s.type === 'uf-root' && q) {
        expect(q.options[q.answerIndex]).toBe(String(s.root));
        rootQ++;
      }
      if (s.type === 'uf-find-step' && q) {
        expect(q.options[q.answerIndex]).toBe(String(s.to));
      }
      if (s.type === 'uf-union' && q) {
        expect(q.options[q.answerIndex]).toBe(String(s.parentRoot));
      }
    }
    expect(rootQ).toBeGreaterThanOrEqual(2);
    // 连续编号根的 union 干扰项去重后不足 3 项 → 合法地不出题
    const tie = run('union-find', { type: 'unionfind', n: 3, operations: [{ op: 'union', a: 1, b: 2 }] });
    const idx = tie.findIndex((s) => s.semantic?.type === 'uf-union');
    expect(generatePredictQuestion(tie, idx - 1)).toBeNull();
  });

  it('kruskal：examine/accept/reject 出题且答案为真实边 id', () => {
    const g = {
      nodes: [
        { id: 'A', x: 0.15, y: 0.5 },
        { id: 'B', x: 0.5, y: 0.2 },
        { id: 'C', x: 0.85, y: 0.5 },
        { id: 'D', x: 0.5, y: 0.8 },
      ],
      edges: [
        { id: 'e1', from: 'A', to: 'B', directed: false, weight: 1 },
        { id: 'e2', from: 'B', to: 'C', directed: false, weight: 2 },
        { id: 'e3', from: 'A', to: 'C', directed: false, weight: 3 },
        { id: 'e4', from: 'C', to: 'D', directed: false, weight: 4 },
      ],
    };
    const steps = run('kruskal', { type: 'graph', algorithm: 'kruskal', graph: g, start: null, end: null });
    let asked = 0;
    for (let i = 0; i + 1 < steps.length; i++) {
      const s = steps[i + 1]!.semantic;
      if (!s || (s.type !== 'kruskal-examine' && s.type !== 'kruskal-accept' && s.type !== 'kruskal-reject')) continue;
      const q = generatePredictQuestion(steps, i)!;
      expect(q.options[q.answerIndex]).toBe(s.edgeId);
      asked++;
    }
    expect(asked).toBeGreaterThanOrEqual(3);
  });

  it('dp-trace：方向题三选项，答案取自 direction', () => {
    const steps = run('lcs', getAlgorithm('lcs')!.defaultInput);
    let asked = 0;
    for (let i = 0; i + 1 < steps.length; i++) {
      const s = steps[i + 1]!.semantic;
      if (!s || s.type !== 'dp-trace') continue;
      const q = generatePredictQuestion(steps, i);
      if (s.direction === 'done') {
        expect(q).toBeNull();
        continue;
      }
      expect(q!.options).toHaveLength(3);
      const label = s.direction === 'diag' ? '对角线（左上）' : s.direction === 'up' ? '上' : '左';
      expect(q!.options[q!.answerIndex]).toBe(label);
      asked++;
    }
    expect(asked).toBeGreaterThanOrEqual(3);
  });

  it('lcs/ed：dp-fill 通用出题覆盖新 choice（match/max/min）', () => {
    for (const id of ['lcs', 'edit-distance'] as const) {
      const steps = run(id, getAlgorithm(id)!.defaultInput);
      let asked = 0;
      for (let i = 0; i + 1 < steps.length; i++) {
        const s = steps[i + 1]!.semantic;
        if (!s || s.type !== 'dp-fill') continue;
        const q = generatePredictQuestion(steps, i);
        if (q && q.kind === 'next-dp-cell') {
          expect(q.options[q.answerIndex]).toBe(String(s.value));
          asked++;
        }
      }
      expect(asked, id).toBeGreaterThan(0);
    }
  });
});

// ---------------------------------------------------------------------------
// 生成器边界分支补强
// ---------------------------------------------------------------------------

describe('生成器边界分支', () => {
  it('hash：空链查找立即未命中；空链插入直达', () => {
    const miss = run('hash-table', { type: 'hash', buckets: 4, initial: [], operation: { op: 'search', key: 'zz' } });
    expect(miss.some((s) => s.semantic?.type === 'hash-probe')).toBe(false);
    expect(miss[miss.length - 1]!.semantic).toMatchObject({ type: 'hash-not-found', key: 'zz' });
    const hit = run('hash-table', { type: 'hash', buckets: 4, initial: [], operation: { op: 'insert', key: 'zz' } });
    expect(hit.some((s) => s.semantic?.type === 'hash-probe')).toBe(false);
    expect(hit[hit.length - 1]!.semantic).toMatchObject({ type: 'hash-insert', slot: hashSlot('zz', 4) });
  });

  it('hash：删除不存在的键 → not-found 分支', () => {
    const steps = run('hash-table', { type: 'hash', buckets: 8, initial: ['cat'], operation: { op: 'delete', key: 'zz' } });
    expect(steps[steps.length - 1]!.semantic).toMatchObject({ type: 'hash-not-found' });
  });

  it('heap：单元素取出（无下滤）；单元素 peek', () => {
    const ex = run('heap-pq', { type: 'heap', initial: [5], operation: { op: 'extract' } });
    expect(ex.some((s) => s.semantic?.type === 'heap-swap')).toBe(false);
    expect(ex.some((s) => s.semantic?.type === 'heap-extract')).toBe(true);
    const pk = run('heap-pq', { type: 'heap', initial: [7], operation: { op: 'peek' } });
    expect(pk[pk.length - 1]!.semantic).toMatchObject({ type: 'heap-peek', value: 7 });
  });

  it('heap：插入值无需上滤（比父小）直接完成', () => {
    const steps = run('heap-pq', { type: 'heap', initial: [9, 5], operation: { op: 'insert', value: 1 } });
    expect(steps.some((s) => s.semantic?.type === 'heap-swap')).toBe(false);
    expect(steps.some((s) => s.semantic?.type === 'heap-insert')).toBe(true);
  });

  it('union-find：union(a,a) 同元素无操作；find 根元素路径为空', () => {
    const steps = run('union-find', { type: 'unionfind', n: 3, operations: [{ op: 'union', a: 2, b: 2 }, { op: 'find', a: 3 }] });
    expect(steps.some((s) => s.semantic?.type === 'uf-union')).toBe(false);
    expect(steps.some((s) => s.semantic?.type === 'uf-compress')).toBe(false);
  });

  it('kruskal：不连通图 → 部分生成树提示', () => {
    const steps = run('kruskal', {
      type: 'graph',
      algorithm: 'kruskal',
      graph: {
        nodes: [
          { id: 'A', x: 0.2, y: 0.5 },
          { id: 'B', x: 0.5, y: 0.5 },
          { id: 'C', x: 0.8, y: 0.5 },
        ],
        edges: [
          { id: 'e1', from: 'A', to: 'B', directed: false, weight: 2 },
          { id: 'e2', from: 'A', to: 'B', directed: false, weight: 5 },
        ].slice(0, 1),
      },
      start: null,
      end: null,
    });
    expect(steps[steps.length - 1]!.description).toContain('不连通');
  });

  it('lcs：完全相同的串 → 全对角回溯', () => {
    const steps = run('lcs', { type: 'dp', kind: 'lcs', a: 'abc', b: 'abc' });
    const traces = steps.map((s) => s.semantic).filter((s): s is Extract<typeof s, { type: 'dp-trace' }> => s?.type === 'dp-trace');
    expect(traces.every((t) => t.direction === 'diag' || t.direction === 'done')).toBe(true);
    expect(steps[steps.length - 1]!.description).toContain('abc');
  });

  it('edit-distance：前缀边界回溯（i=0 插入 / j=0 删除）', () => {
    const steps = run('edit-distance', { type: 'dp', kind: 'edit-distance', a: 'ab', b: 'axyz' });
    const traces = steps.map((s) => s.semantic).filter((s): s is Extract<typeof s, { type: 'dp-trace' }> => s?.type === 'dp-trace');
    expect(traces.some((t) => t.direction === 'left')).toBe(true);
  });
});

/** 与 hashOf 一致的本地计算（避免循环依赖导入测试文件外符号） */
function hashSlot(key: string, buckets: number): number {
  let sum = 0;
  for (const ch of key) sum += ch.charCodeAt(0);
  return sum % buckets;
}
