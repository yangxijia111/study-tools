import { L as A } from '../core/data-structures/seqlist';
import { L as S } from '../core/data-structures/linked-list';
import { L as D } from '../core/data-structures/doubly-list';
import type { CodeLineExplain } from './panels/CodePanel';

export interface Pseudocode {
  title: string;
  lines: CodeLineExplain[];
  /** 一个伪代码步骤可对应多条等价的 C 控制语句。 */
  sourceLines: number[][];
}
type Row = [text: string, sourceLines: number[], note: string];
const program = (title: string, rows: Row[]): Pseudocode => ({
  title, lines: rows.map(([text, , note]) => ({ text, note })), sourceLines: rows.map(([, lines]) => lines),
});

export function operationPseudocode(id: string): Pseudocode | undefined {
  if (id === 'seqlist-insert' || id === 'seqlist-grow') return program('顺序表插入 · 从后向前', [
    ['检查 0 ≤ pos ≤ n；位序 i = pos + 1', [A.insertFn, A.insertRange], '笔记从 1 数位序，数组从 0 数下标。'],
    ['若 n = capacity，申请更大的 newData', [A.insertFull, A.growMalloc], '动态扩容为扩展；有空槽时直接跳到第 6 行。'],
    ['逐格复制 newData[j] ← data[j]', [A.growMove], '只复制当前格，原数组仍然存在。'],
    ['全部复制后，free(data)', [A.growFree], '先复制后释放；释放后不可解引用旧地址。'],
    ['data ← newData；更新 capacity', [A.growRetarget, A.growCapacity], '改接指针和更新容量分两步显示。'],
    ['对 j = n−1 … pos：data[j+1] ← data[j]', [A.insertMove], '从右向左，每行执行一次复制；源格不被清空。'],
    ['data[pos] ← e', [A.insertWrite], '所有后续元素移好后，再写入新值。'],
    ['n ← n + 1', [A.insertSize], '最后更新长度，新增的尾格才属于有效区。'],
  ]);
  if (id === 'seqlist-delete') return program('顺序表删除 · 从前向后', [
    ['检查 0 ≤ pos < n，保存被删元素', [A.deleteFn, A.deleteRange], '空表不可删除；位序 i = pos + 1。'],
    ['对 j = pos … n−2：data[j] ← data[j+1]', [A.deleteMove], '后续元素依次左移，不能反向覆盖。'],
    ['n ← n − 1', [A.deleteSize], '最后一格的旧值可以残留，但已不属于线性表。'],
  ]);
  if (['list-insert', 'list-push-front', 'list-push-back'].includes(id)) {
    const front = id === 'list-push-front';
    const back = id === 'list-push-back';
    const rows: Row[] = [];
    if (!front) rows.push(['p ← head，沿 next 定位前驱', back ? [S.pushBackCurrent, S.pushBackWhile, S.pushBackMove] : [S.insertPrev, S.insertMove, S.insertRange, S.insertMiss], '定位花 O(n)；获得前驱后接线只需 O(1)。']);
    const malloc = front ? S.pushFrontMalloc : back ? S.pushBackMalloc : S.insertMalloc;
    rows.push(
      ['s ← malloc(Node)，检查申请结果', [malloc], '独立申请结点，指针域尚未赋值。'],
      ['s.data ← e', [malloc + 4], '先填写数据，暂不接入原链。'],
      [back ? 's.next ← NULL' : `s.next ← ${front ? 'head' : 'p'}.next`, [front ? S.pushFrontNewNext : back ? S.pushBackNewNull : S.insertNewNext], '先保存后继。原有前驱到后继的连线仍然保留。'],
      [`${front ? 'head' : 'p'}.next ← s`, [front ? S.pushFrontHeadNext : back ? S.pushBackLink : S.insertPrevNext], '旧线断开，新线接入 s；s 的 next 保证后方没有丢失。'],
    );
    return program('单链表插入 · 先接后，再接前', rows);
  }
  if (id === 'list-delete' || id === 'list-delete-at') {
    const at = id === 'list-delete-at';
    return program('单链表删除 · 脱链与释放', [
      ['p ← head，沿 next 找到目标前驱', at ? [S.delAtPrev, S.delAtMove, S.delAtRange, S.delAtMiss] : [S.delValPrev, S.delValPrev + 1, S.delValMiss], '没有找到时返回失败，不修改原链。'],
      ['q ← p.next', [at ? S.delAtTarget : S.delValTarget], '局部指针 q 保存目标地址，释放前仍可访问。'],
      ['p.next ← q.next', [at ? S.delAtBypass : S.delValBypass], '只改前驱的 next；q 已脱链，但 q.next 和内存仍保留。'],
      ['free(q)', [at ? S.delAtFree : S.delValFree], '释放结点。不能在此后读取 q.next。'],
    ]);
  }
  if (id === 'doubly-insert' || id === 'doubly-push-back') {
    const back = id === 'doubly-push-back';
    const malloc = back ? D.pushBackMalloc : D.pushFrontMalloc;
    return program('双链表插入 · prior 在 C 中写作 prev', [
      ...(back ? [['p ← head，沿 next 找到表尾', [D.pushBackTail, D.pushBackMove], '此实现未保存尾指针，找尾仍需 O(n)。'] as Row] : []),
      ['s ← malloc(DNode)，检查申请结果', [malloc], '新结点两个指针域均未赋值。'],
      ['s.data ← e', [malloc + 4], '填入数据。'],
      [back ? 's.next ← NULL' : '① s.next ← p.next', [back ? D.pushBackNewNull : D.pushFrontP2], '先保存原后继。'],
      ...(!back ? [['② 若 p.next ≠ NULL：p.next.prior ← s', [D.pushFrontP3], '只改原后继的反向连线；正向旧线暂时保留。'] as Row] : []),
      ['③ s.prior ← p', [back ? D.pushBackP1 : D.pushFrontP1], '新结点向前连接 p。'],
      ['④ p.next ← s', [back ? D.pushBackP2 : D.pushFrontP4], '最后改 p 的正向连线，恢复双向一致。'],
    ]);
  }
  if (id === 'doubly-delete') return program('双链表删除 · 两侧分别绕过', [
    ['沿 next 找到 q，p = q.prior', [D.delTarget, D.delWhile, D.delMiss], '按值定位仍然需要 O(n)。'],
    ['p.next ← q.next', [D.delBypass1], '正向连线绕过 q，反向连线尚未改变。'],
    ['若 q.next ≠ NULL：q.next.prior ← p', [D.delBypass2], '再修改反向连线；删除尾结点时跳过此赋值。'],
    ['free(q)', [D.delFree], '两侧都接好后才释放 q。'],
  ]);
  return undefined;
}

export function pseudocodeLine(program: Pseudocode, sourceLine: number): number {
  const index = program.sourceLines.findIndex((lines) => lines.includes(sourceLine));
  return index < 0 ? 0 : index + 1;
}
