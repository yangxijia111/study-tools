import type { VizOpSpec } from '../content/types';
import type { VisualState } from '../core/types';
import { seqListFrom } from '../core/data-structures/seqlist';
import { SORT_METAS } from '../core/algorithms/sorting-codes';
import { LINEAR_LABS, opCode, resolveOpParams, type LabDef } from './labs';
import { ADVANCED_LABS } from './labs-advanced';
import { operationPseudocode } from './pseudocode';

export function demoOperation(id: string) {
  const aliases: Record<string, string> = { 'doubly-traverse': 'doubly-traverse-forward', 'kmp-run': 'kmp-search' };
  const canonical = aliases[id] ?? id;
  for (const lab of [...LINEAR_LABS, ...ADVANCED_LABS] as unknown as LabDef<VisualState>[]) {
    const op = lab.ops.find((candidate) => candidate.id === canonical);
    if (op) return { lab, op };
  }
  return undefined;
}

export function lectureDemoUrl(chapter: number, spec: VizOpSpec): string {
  const params = new URLSearchParams({ chapter: String(chapter), op: spec.op });
  if (spec.preset) params.set('preset', JSON.stringify(spec.preset));
  return `/lab?${params.toString()}`;
}

export function courseDemoHref(chapter: number, spec: VizOpSpec): string | null {
  if (spec.op === 'sort-compare') return '/lab?chapter=13&mode=compare';
  if (spec.op === 'sort-run') {
    const algo = spec.preset?.algo;
    if (typeof algo !== 'string' || !Object.hasOwn(SORT_METAS, algo)) return null;
    const params = new URLSearchParams({ chapter: '13', sort: algo });
    const values = spec.preset?.values;
    if (Array.isArray(values) && values.length <= 40 && values.every(Number.isSafeInteger)) {
      params.set('data', values.join(' '));
    }
    return `/lab?${params.toString()}`;
  }
  return demoOperation(spec.op) ? lectureDemoUrl(chapter, spec) : null;
}

export function parseDemoPreset(text: string | null): Record<string, unknown> {
  if (text === null) return {};
  if (text.length > 8192) throw new Error('演示参数过长');
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('演示参数应为一个对象');
  return value as Record<string, unknown>;
}

/** 课程与实验室共用相同参数、同一份算法快照。 */
export function buildLectureDemo(spec: VizOpSpec) {
  const found = demoOperation(spec.op);
  if (!found) throw new Error(`没有找到演示操作：${spec.op}`);
  const { lab, op } = found;
  const preset = spec.preset ?? {};
  let initText = lab.initPlaceholder;
  if (typeof preset.init === 'string') initText = preset.init;
  if (Array.isArray(preset.values)) {
    if (preset.values.length > 64 || preset.values.some((value) => typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value))) throw new Error('初始数据应为最多 64 个整数');
    initText = preset.values.join(' ');
  }
  if (initText.length > 1024) throw new Error('初始数据过长');
  const resolved = resolveOpParams(op.params, Object.fromEntries(op.params.filter((p) => preset[p.key] !== undefined).map((p) => [p.key, String(preset[p.key])])));
  let initial = lab.parseInit(initText);
  if (lab.id === 'seqlist' && preset.capacity !== undefined) {
    const capacity = Number(preset.capacity);
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 64) throw new Error('容量应为 1—64 的整数');
    if (initial.kind === 'array') initial = seqListFrom(initial.cells.slice(0, initial.size).map((c) => c.value!), capacity).steps[0]!.afterState;
  }
  const result = op.run(initial, resolved);
  return { lab, op, initText, initial, params: resolved, result, code: opCode(op), pseudocode: operationPseudocode(op.id) };
}
