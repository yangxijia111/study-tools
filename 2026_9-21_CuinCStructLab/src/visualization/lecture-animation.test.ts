import { describe, expect, it } from 'vitest';
import { CHAPTERS, C_PROGRAMS } from '../content';
import { LECTURE_NOTES, LINEAR_LECTURE_DEMOS } from '../content/lecture-notes';
import { ALL_EXERCISES } from '../exercises/bank';
import { LECTURE_BANK } from '../exercises/bank/bank-lecture';
import { judge, type UserAnswer } from '../exercises/types';
import type { ListState, VizOutcome } from '../core/types';
import { seqListDelete, seqListFrom, seqListInsert, L as A, seqListValues } from '../core/data-structures/seqlist';
import { listDeleteAt, listFrom, listInsertAt, listPushBack, L as S } from '../core/data-structures/linked-list';
import { doublyDeleteValue, doublyListFrom, doublyPushFront, L as D } from '../core/data-structures/doubly-list';
import { buildLectureDemo, lectureDemoUrl, parseDemoPreset } from './lecture-demo';
import { operationPseudocode, pseudocodeLine } from './pseudocode';
import { listEdges as pointerEdges } from '../core/data-structures/list-links';

const end = <T,>(out: VizOutcome<T>): T => out.steps.at(-1)!.afterState;
const node = (state: ListState, id: string) => state.nodes.find((n) => n.id === id)!;
const actualValues = (state: ListState): number[] => {
  const result: number[] = [];
  const seen = new Set<string>();
  let id = node(state, 'n0').next;
  let prev = 'n0';
  while (id) {
    expect(seen.has(id), '不得有意外的环').toBe(false);
    seen.add(id);
    const current = node(state, id);
    expect(current, '指针不得指向不存在的结点').toBeDefined();
    if (state.doubly) expect(current.prev).toBe(prev);
    result.push(current.value!);
    prev = id;
    id = current.next;
  }
  return result;
};

describe('课堂文档对齐', () => {
  it('按日期排列 12 份文件、共 86 页，保留章节 ID 与 14 段结构', () => {
    expect(LECTURE_NOTES).toHaveLength(12);
    expect(LECTURE_NOTES.reduce((sum, note) => sum + note.pages, 0)).toBe(86);
    expect(LECTURE_NOTES.map((note) => Number(note.date))).toEqual(LECTURE_NOTES.map((note) => Number(note.date)).sort((a, b) => a - b));
    expect(CHAPTERS.map((ch) => ch.id)).toEqual(Array.from({ length: 14 }, (_, i) => i));
    expect(CHAPTERS.every((ch) => ch.sections.length === 14)).toBe(true);
    const chapter7 = CHAPTERS.find((ch) => ch.id === 7)!;
    expect(chapter7.sections.find((s) => s.kind === 'animation')?.vizOps?.[0]?.op).toBe('bf-search');
    expect(chapter7.sections.flatMap((s) => s.body ?? []).join()).toContain('Tail(D)=((d,(e)))');
  });
  it('课程的每个重点演示都真实生成步骤，URL 完整保留操作与参数', () => {
    for (const [chapter, specs] of Object.entries(LINEAR_LECTURE_DEMOS)) for (const spec of specs) {
      const url = new URL(lectureDemoUrl(Number(chapter), spec), 'https://local.invalid');
      expect(url.searchParams.get('op')).toBe(spec.op);
      expect(parseDemoPreset(url.searchParams.get('preset'))).toEqual(spec.preset);
      const demo = buildLectureDemo(spec);
      expect(demo.result.ok).toBe(true);
      expect(demo.result.steps.length).toBeGreaterThan(1);
      expect(demo.pseudocode).toBeDefined();
      for (const step of demo.result.steps) expect(pseudocodeLine(demo.pseudocode!, step.codeLine), `${spec.op}: ${step.title}`).toBeGreaterThan(0);
    }
  });
  it('拒绝无效预置参数，不静默改变输入', () => {
    for (const text of ['[]', 'null', '42']) expect(() => parseDemoPreset(text)).toThrow();
    expect(() => buildLectureDemo({ op: 'missing', label: '' })).toThrow();
    expect(() => buildLectureDemo({ op: 'seqlist-insert', label: '', preset: { values: [1, 'bad'] } })).toThrow();
    expect(() => buildLectureDemo({ op: 'seqlist-insert', label: '', preset: { capacity: 1e9 } })).toThrow();
  });
  it('BF 课堂例串和逐行 C 代码一致', () => {
    const demo = buildLectureDemo({ op: 'bf-search', label: '', preset: { init: 'acababca abc' } });
    expect(demo.result.state.kind).toBe('string');
    if (demo.result.state.kind === 'string') expect(demo.result.state.foundAt).toBe(4);
    const move = demo.result.steps.find((step) => step.type === 'move')!;
    expect(C_PROGRAMS['ch07-kmp']!.lines[move.codeLine - 1]).toContain('i = i - j + 1');
    const last = demo.result.steps.at(-1)!;
    expect(C_PROGRAMS['ch07-kmp']!.lines[last.codeLine - 1]).toContain('return j == m');
  });
  it('课堂新编 17 题 ID 唯一、标准答案均能判对', () => {
    expect(LECTURE_BANK).toHaveLength(17);
    expect(new Set(ALL_EXERCISES.map((exercise) => exercise.id)).size).toBe(ALL_EXERCISES.length);
    for (const exercise of LECTURE_BANK) {
      const answer = exercise.answer;
      const user = answer.type === 'text' ? answer.value[0] : answer.type === 'blanks' ? answer.value.map((candidates) => candidates[0]!) : answer.value;
      expect(judge(exercise, user as UserAnswer).correct).toBe(true);
    }
  });
  it('ch06-q82 独立判对正确选项并拒绝典型错误选项', () => {
    const exercise = LECTURE_BANK.find(({ id }) => id === 'ch06-q82')!;
    expect(exercise.knowledgePoint).toBe('10.16 循环队列回绕');
    expect(judge(exercise, 'B').correct).toBe(true);
    for (const incorrect of ['A', 'C', 'D']) expect(judge(exercise, incorrect).correct).toBe(false);
  });
});

describe('顺序表：每条赋值的真实搬移', () => {
  for (const size of [0, 1, 4]) for (let pos = 0; pos <= size; pos++) it(`长度 ${size}，下标 ${pos} 插入：后移 ${size - pos} 次`, () => {
    const initial = end(seqListFrom(Array.from({ length: size }, (_, i) => i + 1), size + 2));
    const out = seqListInsert(initial, pos, 99);
    const copies = out.steps.filter((step) => step.codeLine === A.insertMove);
    expect(copies.map((step) => step.arrayChange?.from)).toEqual(Array.from({ length: size - pos }, (_, i) => size - 1 - i));
    for (const step of copies) {
      const { from, to, value } = step.arrayChange!;
      expect(step.beforeState.cells[from!]!.value).toBe(value);
      expect(step.afterState.cells[from!]!.value).toBe(value);
      expect(step.afterState.cells[to!]!.value).toBe(value);
      expect(step.afterState.size).toBe(size);
    }
    const expected = seqListValues(initial); expected.splice(pos, 0, 99);
    expect(seqListValues(end(out))).toEqual(expected);
  });
  it('删除按前向次序左移，最后才缩短有效区', () => {
    const out = seqListDelete(end(seqListFrom([10, 20, 30, 40], 6)), 1);
    const copies = out.steps.filter((step) => step.arrayChange?.kind === 'copy');
    expect(copies.map((step) => [step.arrayChange!.from, step.arrayChange!.to])).toEqual([[2, 1], [3, 2]]);
    expect(copies.every((step) => step.afterState.size === 4)).toBe(true);
    expect(seqListValues(end(out))).toEqual([10, 30, 40]);
    expect(end(out).cells[3]!.value).toBe(40);
    expect(out.steps.at(-1)!.description).toContain('[10, 30, 40]');
  });
  it('扩容先申请空数组、逐格复制、释放、改指针，再更新容量', () => {
    const initial = end(seqListFrom([10, 20, 30], 3));
    const out = seqListInsert(initial, 1, 15);
    const allocation = out.steps.find((step) => step.codeLine === A.growMalloc)!;
    expect(allocation.afterState.relocation?.cells.every((cell) => cell.value === null)).toBe(true);
    const copies = out.steps.filter((step) => step.codeLine === A.growMove);
    expect(copies.map((step) => step.afterState.relocation?.copied)).toEqual([1, 2, 3]);
    expect(copies.every((step) => seqListValues(step.afterState).join() === '10,20,30')).toBe(true);
    const free = out.steps.find((step) => step.codeLine === A.growFree)!;
    expect(free.afterState.relocation?.oldFreed).toBe(true);
    const retarget = out.steps.find((step) => step.codeLine === A.growRetarget)!;
    expect(retarget.id).toBeGreaterThan(free.id);
    expect(retarget.afterState.relocation).toBeUndefined();
    expect(seqListValues(end(out))).toEqual([10, 15, 20, 30]);
    expect(seqListValues(initial)).toEqual([10, 20, 30]);
  });
  it('非整数下标不能进入搬移循环', () => {
    const initial = end(seqListFrom([1, 2], 4));
    expect(seqListInsert(initial, .5, 8).ok).toBe(false);
    expect(seqListDelete(initial, .5).ok).toBe(false);
  });
});

describe('链表：逐条记录实际 next / prior，而不是数组相邻关系', () => {
  it('单链表第①步保留旧链，第②步才断开旧边并接入新结点', () => {
    const initial = end(listFrom([10, 20, 30]));
    const out = listInsertAt(initial, 1, 15);
    const first = out.steps.find((step) => step.codeLine === S.insertNewNext)!;
    const second = out.steps.find((step) => step.codeLine === S.insertPrevNext)!;
    expect(node(first.afterState, 'n1').next).toBe('n2');
    expect(node(first.afterState, 'n4').next).toBe('n2');
    expect(node(first.afterState, 'n4').floating).toBe(true);
    expect(node(second.afterState, 'n1').next).toBe('n4');
    expect(node(second.afterState, 'n4').next).toBe('n2');
    expect(actualValues(second.afterState)).toEqual([10, 15, 20, 30]);
    expect(pointerEdges(first.afterState)).toContainEqual({ from: 'n4', field: 'next', to: 'n2' });
    const cell = first.memory.cells.find((cell) => cell.id === 'n4')!;
    expect(cell.value).toContain(`next=${first.memory.cells.find((item) => item.id === 'n2')!.addr}`);
    expect(Object.isFrozen(first.afterState.nodes)).toBe(true);
    expect(node(initial, 'n1').next).toBe('n2');
  });
  it('脱链不释放目标，也不抹掉 q.next；free 是下一步', () => {
    const out = listDeleteAt(end(listFrom([10, 20, 30])), 1);
    const unlink = out.steps.find((step) => step.codeLine === S.delAtBypass)!;
    expect(node(unlink.afterState, 'n1').next).toBe('n3');
    expect(node(unlink.afterState, 'n2').next).toBe('n3');
    expect(node(unlink.afterState, 'n2').floating).toBe(true);
    expect(unlink.afterState.pointers.some((pointer) => pointer.name === 'target' && pointer.target === 'n2')).toBe(true);
    const free = out.steps.find((step) => step.codeLine === S.delAtFree)!;
    expect(free.id).toBeGreaterThan(unlink.id);
    expect(free.afterState.nodes.some((node) => node.id === 'n2')).toBe(false);
    expect(actualValues(free.afterState)).toEqual([10, 30]);
  });
  it('双链表四次赋值各自生效，按笔记顺序执行', () => {
    const out = doublyPushFront(end(doublyListFrom([10, 20])), 5);
    const first = out.steps.find((step) => step.codeLine === D.pushFrontP2)!;
    const second = out.steps.find((step) => step.codeLine === D.pushFrontP3)!;
    const third = out.steps.find((step) => step.codeLine === D.pushFrontP1)!;
    const fourth = out.steps.find((step) => step.codeLine === D.pushFrontP4)!;
    expect([first.id, second.id, third.id, fourth.id]).toEqual([2, 3, 4, 5]);
    expect(node(first.afterState, 'n3').next).toBe('n1');
    expect(node(first.afterState, 'n0').next).toBe('n1');
    expect(node(second.afterState, 'n1').prev).toBe('n3');
    expect(node(second.afterState, 'n3').prev).toBeUndefined();
    expect(node(third.afterState, 'n3').prev).toBe('n0');
    expect(node(third.afterState, 'n0').next).toBe('n1');
    expect(actualValues(fourth.afterState)).toEqual([5, 10, 20]);
  });
  it('双链表删除先只改正向，再只改反向，最后释放', () => {
    const out = doublyDeleteValue(end(doublyListFrom([10, 20, 30])), 20);
    const first = out.steps.find((step) => step.codeLine === D.delBypass1)!;
    const second = out.steps.find((step) => step.codeLine === D.delBypass2)!;
    expect(node(first.afterState, 'n1').next).toBe('n3');
    expect(node(first.afterState, 'n3').prev).toBe('n2');
    expect(node(second.afterState, 'n3').prev).toBe('n1');
    expect(node(second.afterState, 'n2').next).toBe('n3');
    expect(actualValues(end(out))).toEqual([10, 30]);
  });
  it('反复插删后正向链与元素序列一致，没有悬垂引用', () => {
    let state = end(listFrom([1, 2, 3]));
    const expected = [1, 2, 3];
    for (let index = 0; index < 8; index++) {
      const pos = index % (expected.length + 1);
      state = end(listInsertAt(state, pos, 20 + index)); expected.splice(pos, 0, 20 + index);
      expect(actualValues(state)).toEqual(expected);
      const remove = (index + 1) % expected.length;
      state = end(listDeleteAt(state, remove)); expected.splice(remove, 1);
      expect(actualValues(state)).toEqual(expected);
    }
    state = end(listPushBack(state, 99)); expected.push(99);
    expect(actualValues(state)).toEqual(expected);
  });
  it('超长和小数位置报告失败，不静默尾插', () => {
    const state = end(listFrom([1, 2]));
    expect(listInsertAt(state, 100, 8).ok).toBe(false);
    expect(listInsertAt(state, .5, 8).ok).toBe(false);
    expect(listDeleteAt(state, .5).ok).toBe(false);
    expect(actualValues(state)).toEqual([1, 2]);
    expect(operationPseudocode('list-insert')).toBeDefined();
  });
});
