/**
 * 双向链表（带头节点）：模型 + 教学步骤生成（DATA_STRUCTURE_SPEC §3）。
 * 教学重点：prev/next 双指针的四步插入与两步绕过删除。
 * 复用 ListState（doubly = true）。
 */
import { SimMem, StepRecorder, intVar, ptrVar } from '../recorder';
import type { ListState, Step, VizOutcome } from '../types';
import { buildLineMap } from '../utils/code-lines';
import { initializeListLinks, listLink, recordListStep, syncListMemory } from './list-links';


/** 教学 C 代码（Step.codeLine 指向这里，1-based） */
export const DOUBLY_LIST_C_CODE: string[] = [
  '/* 双向链表（带头节点）*/',
  '#include <stdio.h>',
  '#include <stdlib.h>',
  '',
  'typedef struct DNode {',
  '    int data;             /* 数据域 */',
  '    struct DNode *prev;   /* 前驱指针：指向上一个节点 */',
  '    struct DNode *next;   /* 后继指针：指向下一个节点 */',
  '} DNode;',
  '',
  'DNode *head;    /* 头指针：指向头节点 */',
  '',
  '/* 初始化：头节点的 prev/next 都置 NULL */',
  'int listInit(void) {',
  '    head = (DNode *)malloc(sizeof(DNode));',
  '    if (head == NULL) {',
  '        return -1;',
  '    }',
  '    head->prev = NULL;',
  '    head->next = NULL;',
  '    return 0;',
  '}',
  '',
  '/* 头插：新节点成为第一个数据节点（注意四步顺序） */',
  'int listPushFront(int value) {',
  '    DNode *newNode = (DNode *)malloc(sizeof(DNode));',
  '    if (newNode == NULL) {',
  '        return -1;',
  '    }',
  '    newNode->data = value;',
  '    newNode->next = head->next;      /* ① s->next = p->next */',
  '    if (head->next != NULL) {',
  '        head->next->prev = newNode;  /* ② p->next->prior = s */',
  '    }',
  '    newNode->prev = head;            /* ③ s->prior = p */',
  '    head->next = newNode;            /* ④ 头节点后继 = 新节点 */',
  '    return 0;',
  '}',
  '',
  '/* 尾插：先走到尾巴，再两步接上 */',
  'int listPushBack(int value) {',
  '    DNode *tail = head;',
  '    while (tail->next != NULL) {',
  '        tail = tail->next;',
  '    }',
  '    DNode *newNode = (DNode *)malloc(sizeof(DNode));',
  '    if (newNode == NULL) {',
  '        return -1;',
  '    }',
  '    newNode->data = value;',
  '    newNode->next = NULL;      /* 新节点是最后一个 */',
  '    newNode->prev = tail;      /* ① 新节点前驱 = 原尾节点 */',
  '    tail->next = newNode;      /* ② 原尾节点后继 = 新节点 */',
  '    return 0;',
  '}',
  '',
  '/* 删除第一个值为 value 的节点：前驱、后继互相绕过 */',
  'int listDeleteValue(int value) {',
  '    DNode *target = head->next;',
  '    while (target != NULL && target->data != value) {',
  '        target = target->next;',
  '    }',
  '    if (target == NULL) {',
  '        return -1;                      /* 没找到 */',
  '    }',
  '    if (target->prev != NULL) {',
  '        target->prev->next = target->next;   /* ① 前驱绕过 */',
  '    }',
  '    if (target->next != NULL) {',
  '        target->next->prev = target->prev;   /* ② 后继绕过 */',
  '    }',
  '    free(target);',
  '    return 0;',
  '}',
  '',
  '/* 正向遍历 */',
  'void traverseForward(void) {',
  '    DNode *current = head->next;',
  '    while (current != NULL) {',
  '        printf("%d <-> ", current->data);',
  '        current = current->next;',
  '    }',
  '    printf("NULL\\n");',
  '}',
  '',
  '/* 反向遍历：先走到尾巴，再一路走 prev */',
  'void traverseBackward(void) {',
  '    DNode *current = head;',
  '    while (current->next != NULL) {',
  '        current = current->next;    /* 先走到最后一个 */',
  '    }',
  '    while (current != head) {       /* 走回头节点为止 */',
  '        printf("%d <-> ", current->data);',
  '        current = current->prev;',
  '    }',
  '    printf("(head)\\n");',
  '}',
  '',
  '/* 销毁：与单向链表相同，先存 next 再 free */',
  'void listDestroy(void) {',
  '    DNode *current = head;',
  '    while (current != NULL) {',
  '        DNode *next = current->next;',
  '        free(current);',
  '        current = next;',
  '    }',
  '    head = NULL;',
  '}',
];


export const L = buildLineMap(DOUBLY_LIST_C_CODE, {
  initMalloc: 'head = (DNode *)malloc(sizeof(DNode));',
  pushFrontMalloc: 'DNode *newNode = (DNode *)malloc(sizeof(DNode));',
  pushFrontP1: 'newNode->prev = head;',
  pushFrontP2: 'newNode->next = head->next;',
  pushFrontP3: 'head->next->prev = newNode;',
  pushFrontP4: 'head->next = newNode;',
  pushBackMalloc: ['DNode *newNode = (DNode *)malloc(sizeof(DNode));', 'int listPushBack('],
  pushBackTail: 'DNode *tail = head;',
  pushBackMove: 'tail = tail->next;',
  pushBackNewNull: 'newNode->next = NULL;',
  pushBackP1: 'newNode->prev = tail;',
  pushBackP2: 'tail->next = newNode;',
  delTarget: 'DNode *target = head->next;',
  delWhile: 'while (target != NULL && target->data != value)',
  delMiss: ['return -1;', 'int listDeleteValue('],
  delBypass1: 'target->prev->next = target->next;',
  delBypass2: 'target->next->prev = target->prev;',
  delFree: 'free(target);',
  fwdFn: 'void traverseForward(void)',
  fwdPrint: 'printf("%d <-> ", current->data);',
  bwdFn: 'void traverseBackward(void)',
  bwdCurrent: 'DNode *current = head;',
  bwdSeek: ['current = current->next;', 'void traverseBackward(void)'],
  bwdPrint: ['printf("%d <-> ", current->data);', 'void traverseBackward(void)'],
  bwdMove: 'current = current->prev;',
  destroyFn: 'void listDestroy(void)',
  destroyFree: 'free(current);',
});

/* ============ 状态构造与读取 ============ */

export function emptyDoublyList(): ListState {
  return {
    kind: 'list',
    nodes: [{ id: 'n0', value: null, next: null, prev: null }],
    sentinel: true,
    doubly: true,
    pointers: [{ name: 'head', target: 'n0' }],
    nextAddr: 0x8000,
    seq: 1,
  };
}

export function doublyListFrom(values: number[]): VizOutcome<ListState> {
  const rec = new StepRecorder<ListState>(emptyDoublyList());
  const mem = new SimMem(0x8000);
  mem.allocObject('n0', '头节点', 'prev=NULL, next=NULL', 'DNode');
  mem.defineVar('head', mem.addrOf('n0'), 'DNode*');
  for (const v of values) {
    const id = `n${rec.state.seq}`;
    rec.state.seq += 1;
    mem.allocObject(id, `DNode(${v})`, `data=${v}`, 'DNode');
    rec.state.nodes.push({ id, value: v });
  }
  initializeListLinks(rec.state);
  updateDoublyMemNext(mem, rec.state);
  recordListStep(rec, mem, {
    type: 'create',
    title: `创建双向链表 head <-> ${values.join(' <-> ')} <-> NULL`,
    description: `每个节点有 prev/next 两个指针，相邻节点互相指向。共 ${values.length} 个数据节点。`,
    beginnerNote: '双向链表每个节点多花一个指针的内存，换来"可以往回走"：找前驱 O(1)，单向链表要重新从头找。',
    codeLine: L.initMalloc,
    variables: [ptrVar('head', mem.addrOf('n0'), 'n0')],
    memory: mem.snapshot(),
    highlight: rec.state.nodes.map((n) => n.id),
    mutate: (s) => {
      s.nextAddr = mem.heapTop;
    },
  });
  return rec.finish();
}

export function doublyListValues(state: ListState): number[] {
  return state.nodes.filter((n) => n.value !== null && !n.floating && !n.freed).map((n) => n.value as number);
}

function nextOf(state: ListState, id: string): string | null {
  const node = state.nodes.find((n) => n.id === id);
  return node === undefined ? null : listLink(state, node, 'next') ?? null;
}

function prevOf(state: ListState, id: string): string | null {
  const node = state.nodes.find((n) => n.id === id);
  return node === undefined ? null : listLink(state, node, 'prev') ?? null;
}

function nodeValue(state: ListState, id: string): number | string {
  return state.nodes.find((n) => n.id === id)?.value ?? '?';
}

function rebuildDoublyMem(state: ListState, extra: Array<{ name: string; target: string | null }> = []): SimMem {
  const mem = new SimMem(state.nextAddr);
  for (const n of state.nodes) {
    if (n.freed) continue;
    mem.allocObject(n.id, n.value === null ? '头节点' : `DNode(${n.value})`, '', 'DNode');
  }
  updateDoublyMemNext(mem, state);
  mem.defineVar('head', mem.addrOf('n0'), 'DNode*');
  for (const p of extra) mem.defineVar(p.name, p.target === null ? null : mem.addrOf(p.target), 'DNode*');
  return mem;
}

function updateDoublyMemNext(mem: SimMem, state: ListState): void {
  syncListMemory(mem, state);
}

/* ============ 操作 ============ */

/** 内部：分配新节点（floating） */
function allocDNode(rec: StepRecorder<ListState>, mem: SimMem, value: number, codeLine: number): string {
  const id = `n${rec.state.seq}`;
  const addr = mem.allocObject(id, `DNode(${value})`, `data=${value}, prev=?, next=?`, 'DNode');
  mem.defineVar('newNode', addr, 'DNode*');
  recordListStep(rec, mem, {
    type: 'create',
    title: `newNode = malloc(sizeof(DNode))（${addr}，模拟地址）`,
    description: `申请一个双向节点，data、prev、next 都尚未赋值。`,
    codeLine,
    variables: [ptrVar('newNode', addr, id), intVar('newNode->data', value)],
    memory: mem.snapshot(),
    highlight: [id],
    mutate: (s) => {
      s.seq += 1;
      s.nodes.push({ id, value: null, floating: true, next: undefined, prev: undefined });
      s.nextAddr = mem.heapTop;
    },
  });
  recordListStep(rec, mem, {
    type: 'assign', title: `newNode->data = ${value};`, codeLine: codeLine + 4,
    description: '写入数据域，两个指针域仍等待下一行接线。', highlight: [id],
    mutate: (s) => { s.nodes.find((n) => n.id === id)!.value = value; },
  });
  return id;
}

/** 内部：四步接线（在 nodeId 之后插入 newNode） */
function linkDoublyAfter(
  rec: StepRecorder<ListState>,
  mem: SimMem,
  nodeId: string,
  newNodeId: string,
  lines: { p1: number; p2: number; p3: number; p4: number },
  nodeName = 'head',
): void {
  const st = rec.state;
  const oldNext = nextOf(st, nodeId);

  const steps: Array<{ line: number; code: string; desc: string; from: string; field: 'next' | 'prev'; to: string | null }> = [
    { line: lines.p2, code: nodeName === 'tail' ? 'newNode->next = NULL;' : `newNode->next = ${nodeName}->next;`, desc: '① 新节点先保存原后继，旧链仍保持。', from: newNodeId, field: 'next', to: oldNext },
  ];
  if (oldNext !== null) steps.push({
    line: lines.p3, code: `${nodeName}->next->prev = newNode;`, desc: '② 只改原后继的 prev：旧的反向连线断开，再连接新节点。正向链还未改变。', from: oldNext, field: 'prev', to: newNodeId,
  });
  steps.push(
    { line: lines.p1, code: `newNode->prev = ${nodeName};`, desc: oldNext === null ? '后继为 NULL，跳过后继的 prev 赋值；新节点的 prev 接向前驱。' : '③ 新节点的 prev 接向前驱。此时还没有改动前驱的 next。', from: newNodeId, field: 'prev', to: nodeId },
    { line: lines.p4, code: `${nodeName}->next = newNode;`, desc: '④ 最后改前驱的 next：旧线断开，新线接上，双向关系恢复一致。', from: nodeId, field: 'next', to: newNodeId },
  );

  for (const [i, meta] of steps.entries()) {
    const isLast = i === steps.length - 1;
    recordListStep(rec, mem, {
      type: isLast ? 'insert' : 'assign',
      title: meta.code,
      description: meta.desc,
      codeLine: meta.line,
      variables: [
        ptrVar('newNode', mem.addrOf(newNodeId), newNodeId),
        ptrVar(nodeName === 'head' ? 'head' : nodeName, mem.addrOf(nodeId), nodeId),
      ],
      memory: mem.snapshot(),
      highlight: [newNodeId, nodeId, oldNext ?? ''].filter(Boolean),
      mutate: (s) => {
        s.nodes.find((n) => n.id === meta.from)![meta.field] = meta.to;
        s.pointers = [{ name: 'head', target: 'n0' }, { name: 'newNode', target: newNodeId }, ...(nodeName === 'head' ? [] : [{ name: nodeName, target: nodeId }])];
        if (isLast) {
          const ni = s.nodes.findIndex((n) => n.id === newNodeId);
          if (ni >= 0) {
            const [node] = s.nodes.splice(ni, 1);
            if (node !== undefined) {
              delete node.floating;
              const pi = s.nodes.findIndex((n) => n.id === nodeId);
              s.nodes.splice(pi + 1, 0, node);
            }
          }
          s.pointers = [{ name: 'head', target: 'n0' }];
          s.nextAddr = mem.heapTop;
        }
      },
    });
  }
}

/** 头插 */
export function doublyPushFront(state: ListState, value: number): VizOutcome<ListState> {
  const rec = new StepRecorder<ListState>(state);
  const mem = rebuildDoublyMem(state);
  const id = allocDNode(rec, mem, value, L.pushFrontMalloc);
  linkDoublyAfter(rec, mem, 'n0', id, { p1: L.pushFrontP1, p2: L.pushFrontP2, p3: L.pushFrontP3, p4: L.pushFrontP4 });
  return rec.finish();
}

/** 尾插 */
export function doublyPushBack(state: ListState, value: number): VizOutcome<ListState> {
  const rec = new StepRecorder<ListState>(state);
  const mem = rebuildDoublyMem(state);

  recordListStep(rec, mem, {
    type: 'move',
    title: 'DNode *tail = head;',
    description: '从头部出发找尾巴。',
    codeLine: L.pushBackTail,
    variables: [ptrVar('tail', mem.addrOf('n0'), 'n0')],
    memory: mem.snapshot(),
    highlight: ['n0'],
    mutate: (s) => {
      s.pointers.push({ name: 'tail', target: 'n0' });
    },
  });

  let cur = 'n0';
  for (;;) {
    const next = nextOf(rec.state, cur);
    if (next === null) break;
    recordListStep(rec, mem, {
      type: 'move',
      title: 'tail = tail->next;',
      description: `tail 移动到值 ${nodeValue(rec.state, next)} 的节点。`,
      codeLine: L.pushBackMove,
      variables: [ptrVar('tail', mem.addrOf(next), next)],
      memory: mem.snapshot(),
      highlight: [next],
      mutate: (s) => {
        const p = s.pointers.find((x) => x.name === 'tail');
        if (p !== undefined) p.target = next;
      },
    });
    cur = next;
  }

  const id = allocDNode(rec, mem, value, L.pushBackMalloc);
  // 尾插三步：newNode->next = NULL（p2 步）、newNode->prev = tail（p1）、tail->next = newNode（p4；无 oldNext 故无 p3）
  linkDoublyAfter(rec, mem, cur, id, { p1: L.pushBackP1, p2: L.pushBackNewNull, p3: L.pushBackP1, p4: L.pushBackP2 }, 'tail');
  return rec.finish();
}

/** 删除第一个值为 value 的节点 */
export function doublyDeleteValue(state: ListState, value: number): VizOutcome<ListState> {
  const rec = new StepRecorder<ListState>(state);
  const mem = rebuildDoublyMem(state);

  recordListStep(rec, mem, {
    type: 'move',
    title: 'DNode *target = head->next;',
    description: '双向链表删除可以直接从目标出发（不需要 prev 指针），因为 target->prev 自带前驱。',
    codeLine: L.delTarget,
    variables: [ptrVar('target', mem.addrOf(nextOf(state, 'n0') ?? ''), nextOf(state, 'n0'))],
    memory: mem.snapshot(),
    mutate: (s) => {
      s.pointers.push({ name: 'target', target: nextOf(state, 'n0') });
    },
  });

  let cur = nextOf(state, 'n0');
  for (;;) {
    if (cur === null) {
      rec.fail('没找到', `链表中不存在值为 ${value} 的节点。`, L.delMiss);
      return rec.finish();
    }
    const v = nodeValue(rec.state, cur);
    if (v === value) {
      recordListStep(rec, mem, {
        type: 'visit',
        title: `target->data（${v}）== ${value}，找到目标`,
        description: '准备执行两步绕过。',
        codeLine: L.delWhile,
        variables: [ptrVar('target', mem.addrOf(cur), cur)],
        memory: mem.snapshot(),
        highlight: [cur],
      });
      break;
    }
    const next = nextOf(rec.state, cur);
    recordListStep(rec, mem, {
      type: 'compare',
      title: `target->data（${v}）!= ${value}，继续走`,
      description: 'target 后移。',
      codeLine: L.delWhile,
      variables: [ptrVar('target', next === null ? null : mem.addrOf(next), next)],
      memory: mem.snapshot(),
      highlight: [next ?? cur],
      mutate: (s) => {
        const p = s.pointers.find((x) => x.name === 'target');
        if (p !== undefined) p.target = next;
      },
    });
    cur = next;
  }

  const targetId = cur as string;
  const prevId = prevOf(rec.state, targetId);
  const nextId = nextOf(rec.state, targetId);

  recordListStep(rec, mem, {
    type: 'assign',
    title:
      prevId === null
        ? 'target->prev 是 NULL，跳过第①步'
        : `target->prev->next = target->next（前驱的 next 绕过目标${nextId === null ? '指向 NULL' : `指向值 ${nodeValue(rec.state, nextId)} 的节点`}）`,
    description: '第①步：让目标的前驱不再指向它。',
    codeLine: L.delBypass1,
    variables: [ptrVar('target', mem.addrOf(targetId), targetId)],
    memory: mem.snapshot(),
    highlight: [targetId, prevId ?? '', nextId ?? ''].filter(Boolean),
    mutate: (s) => {
      if (prevId !== null) s.nodes.find((n) => n.id === prevId)!.next = nextId;
    },
  });

  recordListStep(rec, mem, {
    type: 'assign',
    title:
      nextId === null
        ? 'target->next 是 NULL，跳过第②步'
        : `target->next->prev = target->prev（后继的 prev 绕过目标${prevId === null ? '指向 NULL' : `指向值 ${nodeValue(rec.state, prevId)} 的节点`}）`,
    description: '第②步：让目标的后继也不再指向它。两步之后目标完全脱链。',
    codeLine: L.delBypass2,
    variables: [ptrVar('target', mem.addrOf(targetId), targetId)],
    memory: mem.snapshot(),
    highlight: [targetId, prevId ?? '', nextId ?? ''].filter(Boolean),
    mutate: (s) => {
      if (nextId !== null) s.nodes.find((n) => n.id === nextId)!.prev = prevId;
      const ti = s.nodes.findIndex((n) => n.id === targetId);
      if (ti >= 0) {
        const [node] = s.nodes.splice(ti, 1);
        if (node !== undefined) {
          node.floating = true;
          s.nodes.push(node);
        }
      }
      s.pointers = s.pointers.filter((p) => p.name !== 'prev->next');
    },
  });

  mem.freeObject(targetId);
  recordListStep(rec, mem, {
    type: 'free',
    title: `free(target)（释放值 ${nodeValue(rec.state, targetId)} 的节点）`,
    description: '脱链节点必须释放。双向链表删除只需改两个指针，目标已知时改指针为 O(1)；本次按值寻找目标仍花 O(n)。',
    codeLine: L.delFree,
    memory: mem.snapshot(),
    highlight: [targetId],
    mutate: (s) => {
      s.nodes = s.nodes.filter((n) => n.id !== targetId);
      s.pointers = [{ name: 'head', target: 'n0' }];
      s.nextAddr = mem.heapTop;
    },
  });

  return rec.finish();
}

/** 正向遍历 */
export function doublyTraverseForward(state: ListState): VizOutcome<ListState> {
  const rec = new StepRecorder<ListState>(state);
  const mem = rebuildDoublyMem(state);
  const seen: number[] = [];
  let cur = nextOf(state, 'n0');
  while (cur !== null) {
    const v = nodeValue(rec.state, cur) as number;
    seen.push(v);
    recordListStep(rec, mem, {
      type: 'visit',
      title: `printf 输出 ${v}`,
      description: `正向（沿 next）已输出：${seen.join(' <-> ')}`,
      codeLine: L.fwdPrint,
      variables: [ptrVar('current', mem.addrOf(cur), cur)],
      memory: mem.snapshot(),
      highlight: [cur],
      mutate: (s) => {
        s.pointers = [{ name: 'head', target: 'n0' }, { name: 'current', target: cur }];
      },
    });
    cur = nextOf(rec.state, cur);
  }
  recordListStep(rec, mem, {
    type: 'info',
    title: 'current == NULL，正向遍历结束',
    description: `正向结果：${seen.join(' <-> ')} <-> NULL`,
    codeLine: L.fwdFn,
    memory: mem.snapshot(),
  });
  return rec.finish();
}

/** 反向遍历（教学重点：沿 prev 往回走） */
export function doublyTraverseBackward(state: ListState): VizOutcome<ListState> {
  const rec = new StepRecorder<ListState>(state);
  const mem = rebuildDoublyMem(state);

  recordListStep(rec, mem, {
    type: 'move',
    title: 'DNode *current = head; 然后一路 next 走到尾巴',
    description: '反向遍历要先花 O(n) 走到最后一个节点。',
    codeLine: L.bwdFn,
    variables: [ptrVar('current', mem.addrOf('n0'), 'n0')],
    memory: mem.snapshot(),
    mutate: (s) => {
      s.pointers.push({ name: 'current', target: 'n0' });
    },
  });

  let cur = 'n0';
  while (nextOf(rec.state, cur) !== null) {
    cur = nextOf(rec.state, cur) as string;
    recordListStep(rec, mem, {
      type: 'move',
      title: 'current = current->next;（找尾巴）',
      description: `走到值 ${nodeValue(rec.state, cur)} 的节点。`,
      codeLine: L.bwdCurrent,
      variables: [ptrVar('current', mem.addrOf(cur), cur)],
      memory: mem.snapshot(),
      highlight: [cur],
      mutate: (s) => {
        const p = s.pointers.find((x) => x.name === 'current');
        if (p !== undefined) p.target = cur;
      },
    });
  }

  const seen: number[] = [];
  while (cur !== 'n0') {
    const v = nodeValue(rec.state, cur) as number;
    seen.push(v);
    recordListStep(rec, mem, {
      type: 'visit',
      title: `printf 输出 ${v}`,
      description: `反向（沿 prev）已输出：${seen.join(' <-> ')}`,
      codeLine: L.bwdPrint,
      variables: [ptrVar('current', mem.addrOf(cur), cur)],
      memory: mem.snapshot(),
      highlight: [cur],
    });
    const prev = prevOf(rec.state, cur);
    if (prev === null) break;
    recordListStep(rec, mem, {
      type: 'move',
      title: 'current = current->prev;',
      description: `沿 prev 指针回退到值 ${nodeValue(rec.state, prev)} 的节点。`,
      beginnerNote: 'prev 里存的是前一个节点的地址。这就是双向链表的价值：不需要重新从头找。',
      codeLine: L.bwdMove,
      variables: [ptrVar('current', mem.addrOf(prev), prev)],
      memory: mem.snapshot(),
      highlight: [prev],
      mutate: (s) => {
        const p = s.pointers.find((x) => x.name === 'current');
        if (p !== undefined) p.target = prev;
      },
    });
    cur = prev;
  }

  recordListStep(rec, mem, {
    type: 'info',
    title: 'current == head，反向遍历结束',
    description: `反向结果：${seen.join(' <-> ')} <-> (head)`,
    codeLine: L.bwdFn,
    memory: mem.snapshot(),
  });
  return rec.finish();
}

/** 销毁 */
export function doublyDestroy(state: ListState): VizOutcome<ListState> {
  const rec = new StepRecorder<ListState>(state);
  const mem = rebuildDoublyMem(state);
  let cur: string | null = 'n0';
  while (cur !== null) {
    const next = nextOf(rec.state, cur);
    const v = nodeValue(rec.state, cur);
    mem.freeObject(cur);
    recordListStep(rec, mem, {
      type: 'free',
      title: `free(current)（释放${v === '-' ? '头节点' : `值 ${v} 的节点`}，先记下 next = ${next === null ? 'NULL' : `值 ${nodeValue(rec.state, next)}`}）`,
      description: '与单向链表一致：先保存 next，再 free。',
      codeLine: L.destroyFree,
      memory: mem.snapshot(),
      highlight: [cur],
      mutate: (s) => {
        s.nodes = s.nodes.filter((n) => n.id !== cur);
        s.pointers = [{ name: 'head', target: next ?? null }];
      },
    });
    cur = next;
  }
  recordListStep(rec, mem, {
    type: 'info',
    title: 'head = NULL，销毁完成',
    description: '全部节点已释放。',
    codeLine: L.destroyFn,
    memory: mem.snapshot(),
  });
  return rec.finish();
}

export type DoublyListStep = Step<ListState>;
