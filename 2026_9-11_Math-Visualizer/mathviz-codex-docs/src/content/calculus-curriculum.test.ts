// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { DEFAULT_DERIVATIVE, validDerivative } from '@/domain/derivative';
import { DEFAULT_INTEGRAL, validIntegral } from '@/domain/integral';
import { DEFAULT_LIMIT, validLimit } from '@/domain/limit';
import { DEFAULT_NEWTON, validNewton } from '@/domain/newton';
import { isValidViewport } from '@/domain/scene';
import { DEFAULT_TAYLOR, validTaylor } from '@/domain/taylor';
import { compileNumericFunction, compileParametricCurve } from '@/math/compiler';
import { derivativeReadout, prepareDerivative } from '@/math/derivative';
import { calculateIntegral } from '@/math/integral';
import { observeLimit } from '@/math/limit';
import { parseExpression } from '@/math/parser';
import { evaluateTaylor, prepareTaylor } from '@/math/taylor';
import { LEARNING_CHAPTERS, LEARNING_LESSONS } from './calculus-curriculum';

function lesson(id: string) {
  const value = LEARNING_LESSONS.find(item => item.id === id);
  if (!value) throw new Error(`Unknown lesson: ${id}`);
  return value;
}

function prepare(id: string) {
  const item = lesson(id);
  const parsed = parseExpression(item.latex);
  if (!parsed.ok) throw new Error(parsed.error.message);
  const compiled = compileNumericFunction(parsed.value.mathJson);
  if (!compiled.ok) throw new Error(compiled.error.message);
  return { item, json: parsed.value.mathJson, fn: compiled.value };
}

describe('高数课程目录', () => {
  it('章节顺序完整，所有演示唯一归属于对应章节', () => {
    expect(LEARNING_CHAPTERS.map(chapter => chapter.number)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    const chapterIds = LEARNING_CHAPTERS.map(chapter => chapter.id);
    const lessonIds = LEARNING_LESSONS.map(item => item.id);
    const references = LEARNING_CHAPTERS.flatMap(chapter => chapter.lessonIds);
    expect(new Set(chapterIds).size).toBe(chapterIds.length);
    expect(new Set(lessonIds).size).toBe(lessonIds.length);
    expect(new Set(references).size).toBe(references.length);
    expect(references.toSorted()).toEqual(lessonIds.toSorted());
    for (const chapter of LEARNING_CHAPTERS) {
      expect(chapter.topics.length).toBeGreaterThan(0);
      for (const id of chapter.lessonIds) expect(lesson(id).chapterId).toBe(chapter.id);
    }
  });

  it('既有课程 ID、章节归属和实验模式保持兼容，已有学习记录仍能定位同一课程', () => {
    const existingContracts = [
      ['function-parameters', 'function-limit', 'graph'],
      ['parametric-circle', 'function-limit', 'graph'],
      ['limit-sinc', 'function-limit', 'limit'],
      ['continuity-hole', 'function-limit', 'limit'],
      ['derivative-secant', 'derivative', 'derivative'],
      ['derivative-extrema', 'derivative', 'derivative'],
      ['derivative-concavity', 'derivative', 'derivative'],
      ['integral-riemann', 'integral', 'integral'],
      ['integral-accumulation', 'integral', 'integral'],
      ['integral-signed-area', 'integral', 'integral'],
      ['multivariable-slice', 'multivariable', 'derivative'],
      ['taylor-sin', 'series', 'taylor'],
      ['taylor-exp', 'series', 'taylor'],
      ['series-partial-sum', 'series', 'graph'],
    ] as const;
    const addedContracts = [
      ['limit-jump', 'function-limit', 'limit'],
      ['limit-unbounded', 'function-limit', 'limit'],
      ['limit-domain-boundary', 'function-limit', 'limit'],
    ] as const;
    const contracts = [...existingContracts, ...addedContracts];
    expect(LEARNING_LESSONS).toHaveLength(17);
    expect(LEARNING_LESSONS.map(item => item.id).toSorted())
      .toEqual(contracts.map(([id]) => id).toSorted());
    for (const [id, chapterId, mode] of contracts) {
      expect(lesson(id)).toMatchObject({ id, chapterId, mode });
    }
  });

  it('每个极限课均给出逐课适用范围，区分数值取样与理论结论', () => {
    for (const item of LEARNING_LESSONS.filter(value => value.mode === 'limit')) {
      expect(item.limitation?.trim().length, item.id).toBeGreaterThan(0);
    }
    expect(lesson('limit-sinc').limitation).toContain('弧度');
    expect(lesson('continuity-hole').limitation).toContain('x≠1');
    expect(lesson('limit-domain-boundary').limitation).toContain('x≥0');
  });

  it('端点课提交前的观察提示引导比较，不预先给出右极限与连续性答案', () => {
    const item = lesson('limit-domain-boundary');
    expect(item.observation).toContain('比较');
    expect(item.observation).not.toMatch(/接近目标点值\s*0|右极限为?\s*0|右连续/);
    expect(item.answer).toContain('右极限为 0');
    expect(item.answer).toContain('右连续');
  });

  it('未实现的微分方程不被牛顿求根等其他模式替代', () => {
    const chapter = LEARNING_CHAPTERS.find(item => item.number === 7);
    expect(chapter?.lessonIds).toEqual([]);
    expect(chapter?.limitation).toContain('暂无常微分方程专门演示');
    expect(LEARNING_CHAPTERS.filter(item => item.space).map(item => item.number)).toEqual([4, 5]);
  });

  it.each(LEARNING_LESSONS)('$id 的表达式可由现有解析和编译服务处理', item => {
    const parsed = parseExpression(item.latex);
    expect(parsed.ok, JSON.stringify(parsed)).toBe(true);
    if (!parsed.ok) return;
    const compiled = parsed.value.kind === 'parametric-curve'
      ? compileParametricCurve(parsed.value.mathJson)
      : compileNumericFunction(parsed.value.mathJson);
    expect(compiled.ok, JSON.stringify(compiled)).toBe(true);
    if (parsed.value.kind === 'parametric-curve') expect(item.mode).toBe('graph');
    for (const field of ['title', 'summary', 'formula', 'goal', 'action', 'observation', 'question', 'answer'] as const) {
      expect(item[field].trim().length).toBeGreaterThan(0);
    }
  });

  it.each(LEARNING_LESSONS)('$id 的视口和实验设置符合现有领域约束', item => {
    if (item.viewport) expect(isValidViewport(item.viewport)).toBe(true);
    const settings = item.settings ?? {};
    if (settings.derivative) expect(validDerivative({ ...DEFAULT_DERIVATIVE, ...settings.derivative })).toBe(true);
    if (settings.integral) expect(validIntegral({ ...DEFAULT_INTEGRAL, ...settings.integral })).toBe(true);
    if (settings.limit) expect(validLimit({ ...DEFAULT_LIMIT, ...settings.limit })).toBe(true);
    if (settings.taylor) expect(validTaylor({ ...DEFAULT_TAYLOR, ...settings.taylor })).toBe(true);
    if (settings.newton) expect(validNewton({ ...DEFAULT_NEWTON, ...settings.newton })).toBe(true);
    expect(Object.keys(settings)).toEqual(item.mode === 'graph' ? [] : [item.mode]);
    if (item.mode !== 'graph') expect(settings[item.mode]?.enabled).toBe(true);
  });
});

describe('演示与数学解释一致', () => {
  it('跳跃示例左右各自稳定也不能合成一个双侧极限', () => {
    const { item, fn } = prepare('limit-jump');
    expect(fn(0, {})).toBeNull();
    for (const h of [1, 0.01, 1e-6]) {
      const result = observeLimit(fn, {}, { ...DEFAULT_LIMIT, ...item.settings?.limit, h });
      expect(result.at).toBeNull();
      expect(result.candidate).toBeNull();
      expect(result.rows).toHaveLength(4);
      for (const row of result.rows) {
        expect(row.left).toBe(-1);
        expect(row.right).toBe(1);
      }
    }
  });

  it('无界示例两侧读数同步增长，但不冒充有限候选极限或目标点值', () => {
    const { item, fn } = prepare('limit-unbounded');
    const result = observeLimit(fn, {}, { ...DEFAULT_LIMIT, ...item.settings?.limit, h: 1 });
    expect(result.at).toBeNull();
    expect(result.candidate).toBeNull();
    expect(result.rows.map(row => row.left)).toEqual([1, 4, 16, 64]);
    expect(result.rows.map(row => row.right)).toEqual([1, 4, 16, 64]);
    const closer = observeLimit(fn, {}, { ...DEFAULT_LIMIT, ...item.settings?.limit, h: 1e-6 });
    expect(closer.at).toBeNull();
    expect(closer.candidate).toBeNull();
    expect(closer.rows.at(-1)?.left).toBeCloseTo(64_000_000_000_000, -1);
    expect(closer.rows.every(row => Number.isFinite(row.left) && row.left === row.right)).toBe(true);
  });

  it('定义域端点保留函数值和右侧样本，缺失左样本不伪造共同候选值', () => {
    const { item, fn } = prepare('limit-domain-boundary');
    expect(fn(-1, {})).toBeNull();
    expect(fn(0, {})).toBe(0);
    const observations = [1, 0.01, 1e-6].map(h =>
      observeLimit(fn, {}, { ...DEFAULT_LIMIT, ...item.settings?.limit, h }));
    for (const result of observations) {
      expect(result.at).toBe(0);
      expect(result.candidate).toBeNull();
      expect(result.rows.map(row => row.left)).toEqual([null, null, null, null]);
      expect(result.rows.every(row => row.right !== null && row.right > 0)).toBe(true);
    }
    expect(observations[0].rows[0].right).toBe(1);
    expect(observations[1].rows[0].right).toBe(0.1);
    expect(observations[1].rows[3].right).toBeCloseTo(0.03535533905932738, 12);
    expect(observations[2].rows[3].right).toBeLessThan(0.001);
    const interior = observeLimit(fn, {}, { ...DEFAULT_LIMIT, ...item.settings?.limit, c: 1, h: 1e-6 });
    expect(interior.at).toBe(1);
    expect(interior.candidate).toBeCloseTo(1, 10);
  });

  it('极限示例保留原式的去心定义域', () => {
    for (const [id, c, target] of [['limit-sinc', 0, 1], ['continuity-hole', 1, 2]] as const) {
      const { item, fn } = prepare(id);
      const settings = { ...DEFAULT_LIMIT, ...item.settings?.limit, c, h: 1e-4 };
      expect(fn(c, {})).toBeNull();
      const result = observeLimit(fn, {}, settings);
      expect(result.at).toBeNull();
      expect(result.candidate).toBeCloseTo(target, 7);
    }
  });

  it('割线从两侧逼近切线，并正确展示极值和凹凸所用斜率', () => {
    const { fn, json } = prepare('derivative-secant');
    const derivative = prepareDerivative(json, fn);
    for (const dx of [-1e-5, 1e-5]) expect(derivativeReadout(fn, derivative, {}, 1, dx).secant).toBeCloseTo(2, 4);
    const extrema = prepare('derivative-extrema');
    const d = prepareDerivative(extrema.json, extrema.fn);
    expect(d.fn(-2, {})).toBeGreaterThan(0);
    expect(d.fn(0, {})).toBeLessThan(0);
    expect(d.fn(2, {})).toBeGreaterThan(0);
    expect(d.fn(-1, {})).toBe(0);
    expect(d.fn(1, {})).toBe(0);
    const concavity = prepare('derivative-concavity');
    const dc = prepareDerivative(concavity.json, concavity.fn);
    expect(dc.fn(-1, {})).toBe(3);
    expect(dc.fn(0, {})).toBe(0);
    expect(dc.fn(1, {})).toBe(3);
    expect(concavity.fn(-0.1, {})).toBeLessThan(0);
    expect(concavity.fn(0.1, {})).toBeGreaterThan(0);
  });

  it('黎曼和加密改善该示例，变上限与有向面积读数相符', () => {
    const riemann = prepare('integral-riemann');
    const initial = { ...DEFAULT_INTEGRAL, ...riemann.item.settings?.integral };
    const coarse = calculateIntegral(riemann.fn, {}, initial);
    const fine = calculateIntegral(riemann.fn, {}, { ...initial, n: 40 });
    expect(coarse.sum).not.toBeNull();
    expect(fine.sum).not.toBeNull();
    expect(Math.abs(fine.sum! - 8 / 3)).toBeLessThan(Math.abs(coarse.sum! - 8 / 3));
    const accumulated = prepare('integral-accumulation');
    for (const [b, expected] of [[0, 0], [1, 0.5], [2, 2]]) {
      const result = calculateIntegral(accumulated.fn, {}, { ...DEFAULT_INTEGRAL, ...accumulated.item.settings?.integral, b });
      expect(result.numeric).toBeCloseTo(expected, 10);
    }
    const signed = prepare('integral-signed-area');
    expect(calculateIntegral(signed.fn, {}, { ...DEFAULT_INTEGRAL, ...signed.item.settings?.integral }))
      .toMatchObject({ sum: 0, numeric: 0, positive: 0.5, negative: -0.5 });
  });

  it('正弦和指数演示能生成设置指定的 Taylor 多项式', () => {
    for (const id of ['taylor-sin', 'taylor-exp']) {
      const { item, json, fn } = prepare(id);
      const settings = { ...DEFAULT_TAYLOR, ...item.settings?.taylor };
      const model = prepareTaylor(json, settings.order);
      expect(model.ok, JSON.stringify(model)).toBe(true);
      if (!model.ok) continue;
      const result = evaluateTaylor(model.value, settings.center, {});
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.value.fn(settings.center, {})).toBe(fn(settings.center, {}));
    }
  });

  it('几何级数示例保留有限和在收敛范围之外也能求值的区别', () => {
    const { fn } = prepare('series-partial-sum');
    expect(fn(0.5, {})).toBe(1.96875);
    expect(fn(1, {})).toBe(6);
    expect(fn(-1, {})).toBe(0);
    expect(fn(1.2, {})).toBeCloseTo(9.92992, 10);
    const shorter = parseExpression('1+x+x^2+x^3+x^4');
    if (!shorter.ok) throw new Error(shorter.error.message);
    const compiled = compileNumericFunction(shorter.value.mathJson);
    if (!compiled.ok) throw new Error(compiled.error.message);
    expect(compiled.value(0.5, {})).toBe(1.9375);
    expect(compiled.value(1, {})).toBe(5);
  });
});
