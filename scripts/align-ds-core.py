"""Scoped source migration for the lecture animation model. Never writes outside this workspace."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / '2026_9-21_CuinCStructLab/src'

def save(relative, transform):
    path = (SRC / relative).resolve()
    if not path.is_relative_to(ROOT):
        raise ValueError(path)
    before = path.read_text(encoding='utf-8')
    path.write_text(transform(before), encoding='utf-8')

def linked(s):
    s = s.replace("import { buildLineMap } from '../utils/code-lines';", "import { buildLineMap } from '../utils/code-lines';\nimport { initializeListLinks, listLink, recordListStep, syncListMemory } from './list-links';")
    s = s.replace("nodes: [{ id: 'n0', value: null }]", "nodes: [{ id: 'n0', value: null, next: null }]")
    s = s.replace('  // 让内存面板 value 显示 next 链', '  initializeListLinks(rec.state);\n  // 让内存面板 value 显示 next 链')
    a = s.index('function updateMemNextChain(')
    b = s.index('/* ============ 操作', a)
    s = s[:a] + '''function updateMemNextChain(mem: SimMem, state: ListState): void {
  syncListMemory(mem, state);
}

function nextOf(state: ListState, node: ListNodeV): string | null {
  return listLink(state, node, 'next') ?? null;
}

''' + s[b:]
    s = s.replace('s.nodes.push({ id, value, floating: true });', 's.nodes.push({ id, value: null, floating: true, next: undefined });')
    s = s.replace('在堆上申请一个 Node 大小的内存，填入 data = ${value}。此时它还没有接入链表。', '申请独立节点。data 和 next 尚未赋值，节点还没有接入链表。')
    s = s.replace('  return id;\n}\n\n/** 内部：接线', '''  rec.record({
    type: 'assign', title: `newNode->data = ${value};`,
    description: '先写数据域；next 仍未赋值，不可沿它访问。', codeLine: codeLine + 4,
    variables: [ptrVar('newNode', addr, id), intVar('value', value)], highlight: [id],
    mutate: (s) => { s.nodes.find((n) => n.id === id)!.value = value; },
  });
  return id;
}

/** 内部：接线''')
    a = s.index('      // 幽灵指针展示新箭头（ghost）')
    b = s.index('\n    },', a)
    s = s[:a] + "      s.nodes.find((n) => n.id === newNodeId)!.next = oldNext;\n      s.pointers = [{ name: 'head', target: 'n0' }, { name: prevName, target: prevId }, { name: 'newNode', target: newNodeId }].filter((p, i, all) => all.findIndex((x) => x.name === p.name) === i);" + s[b:]
    s = s.replace('      // 正式入链：从末尾 floating 移到 prev 之后', "      s.nodes.find((n) => n.id === prevId)!.next = newNodeId;\n      // 正式入链：从末尾 floating 移到 prev 之后")
    s = s.replace('从这一刻起，再没有任何指针指向 target，它成了"孤儿节点"——所以下一步必须 free。', '前驱已绕过 target，但局部指针 target 仍保存它的地址，才能在下一步 free(target)。脱链不等于释放。')
    s = s.replace('      const ti = s.nodes.findIndex((n) => n.id === targetId);', "      s.nodes.find((n) => n.id === prevId)!.next = targetNext;\n      const ti = s.nodes.findIndex((n) => n.id === targetId);")
    # Keep the C tail-insertion listing in precisely the same execution order as the trace.
    a = s.index("  '    Node *newNode = (Node *)malloc(sizeof(Node));',", s.index("  'int listPushBack(int value)"))
    b = s.index("  '    current->next = newNode;", a)
    s = s[:a] + '''  '    Node *current = head;',
  '    while (current->next != NULL) {   /* 先定位尾节点 */',
  '        current = current->next;',
  '    }',
  '    Node *newNode = (Node *)malloc(sizeof(Node));',
  '    if (newNode == NULL) {',
  '        return -1;',
  '    }',
  '    newNode->data = value;',
  '    newNode->next = NULL;         /* 新节点将是最后一个 */',
''' + s[b:]
    s = s.replace('  rec.record({', '  recordListStep(rec, mem, {')
    return s

def doubly(s):
    s = s.replace("import { buildLineMap } from '../utils/code-lines';", "import { buildLineMap } from '../utils/code-lines';\nimport { initializeListLinks, listLink, recordListStep, syncListMemory } from './list-links';")
    s = s.replace("nodes: [{ id: 'n0', value: null }]", "nodes: [{ id: 'n0', value: null, next: null, prev: null }]")
    s = s.replace('  updateDoublyMemNext(mem, rec.state);', '  initializeListLinks(rec.state);\n  updateDoublyMemNext(mem, rec.state);', 1)
    a = s.index('function chainOf(')
    b = s.index('function nodeValue(', a)
    s = s[:a] + '''function nextOf(state: ListState, id: string): string | null {
  const node = state.nodes.find((n) => n.id === id);
  return node === undefined ? null : listLink(state, node, 'next') ?? null;
}

function prevOf(state: ListState, id: string): string | null {
  const node = state.nodes.find((n) => n.id === id);
  return node === undefined ? null : listLink(state, node, 'prev') ?? null;
}

''' + s[b:]
    a = s.index('function updateDoublyMemNext(')
    b = s.index('/* ============ 操作', a)
    s = s[:a] + '''function updateDoublyMemNext(mem: SimMem, state: ListState): void {
  syncListMemory(mem, state);
}

''' + s[b:]
    s = s.replace('s.nodes.push({ id, value, floating: true });', 's.nodes.push({ id, value: null, floating: true, next: undefined, prev: undefined });')
    s = s.replace('申请一个双向节点，data = ${value}，prev/next 待接线。', '申请一个双向节点，data、prev、next 都尚未赋值。')
    s = s.replace('  return id;\n}\n\n/** 内部：四步', '''  rec.record({
    type: 'assign', title: `newNode->data = ${value};`, codeLine: codeLine + 4,
    description: '写入数据域，两个指针域仍等待下一行接线。', highlight: [id],
    mutate: (s) => { s.nodes.find((n) => n.id === id)!.value = value; },
  });
  return id;
}

/** 内部：四步''')
    # Textbook order: s->next, old successor->prior, s->prior, p->next.
    a = s.index('  const steps: Array<', s.index('function linkDoublyAfter('))
    b = s.index('\n  for (const [i, meta]', a)
    s = s[:a] + '''  const steps: Array<{ line: number; code: string; desc: string; from: string; field: 'next' | 'prev'; to: string | null }> = [
    { line: lines.p2, code: `newNode->next = ${nodeName}->next;`, desc: '① 新节点先保存原后继，旧链仍保持。', from: newNodeId, field: 'next', to: oldNext },
  ];
  if (oldNext !== null) steps.push({
    line: lines.p3, code: `${nodeName}->next->prev = newNode;`, desc: '② 只改原后继的 prev：旧的反向连线断开，再连接新节点。正向链还未改变。', from: oldNext, field: 'prev', to: newNodeId,
  });
  steps.push(
    { line: lines.p1, code: `newNode->prev = ${nodeName};`, desc: oldNext === null ? '后继为 NULL，跳过后继的 prev 赋值；新节点的 prev 接向前驱。' : '③ 新节点的 prev 接向前驱。此时还没有改动前驱的 next。', from: newNodeId, field: 'prev', to: nodeId },
    { line: lines.p4, code: `${nodeName}->next = newNode;`, desc: '④ 最后改前驱的 next：旧线断开，新线接上，双向关系恢复一致。', from: nodeId, field: 'next', to: newNodeId },
  );
''' + s[b:]
    s = s.replace('      mutate: (s) => {\n        if (isLast)', "      mutate: (s) => {\n        s.nodes.find((n) => n.id === meta.from)![meta.field] = meta.to;\n        s.pointers = [{ name: 'head', target: 'n0' }, { name: 'newNode', target: newNodeId }, ...(nodeName === 'head' ? [] : [{ name: nodeName, target: nodeId }])];\n        if (isLast)")
    a = s.index('      // 展示前驱 next 箭头改向')
    b = s.index('\n    },', a)
    s = s[:a] + "      if (prevId !== null) s.nodes.find((n) => n.id === prevId)!.next = nextId;" + s[b:]
    s = s.replace('      const ti = s.nodes.findIndex((n) => n.id === targetId);', "      if (nextId !== null) s.nodes.find((n) => n.id === nextId)!.prev = prevId;\n      const ti = s.nodes.findIndex((n) => n.id === targetId);")
    # Listing uses prev as the C spelling of the notes' prior field.
    s = s.replace("  '    newNode->prev = head;            /* ① 新节点前驱 = 头节点 */',\n", '')
    s = s.replace('/* ② 新节点后继 = 原首节点 */', '/* ① s->next = p->next */')
    s = s.replace('/* ③ 原首节点前驱 = 新节点 */', '/* ② p->next->prior = s */')
    s = s.replace("  '    head->next = newNode;            /* ④", "  '    newNode->prev = head;            /* ③ s->prior = p */',\n  '    head->next = newNode;            /* ④")
    s = s.replace('比单向少走一遍找前驱。', '目标已知时改指针为 O(1)；本次按值寻找目标仍花 O(n)。')
    s = s.replace('  rec.record({', '  recordListStep(rec, mem, {')
    return s

def seq(s):
    s = s.replace('int newCap = L->capacity * 2;', 'int newCap = L->capacity > 0 ? L->capacity * 2 : 1;')
    s = s.replace("  growFree: 'free(L->data);',", "  growFree: 'free(L->data);',\n  growRetarget: 'L->data = newData;',\n  growCapacity: 'L->capacity = newCap;',")
    a = s.index('    mutate: (s) => {\n      const newCells', s.index('function grow('))
    b = s.index('\n}\n\n/** 在下标 pos 插入', a)
    s = s[:a] + '''    mutate: (s) => {
      s.relocation = { cells: makeCells(newCap), capacity: newCap, copied: 0 };
    },
  });

  for (let i = 0; i < state.size; i++) {
    const value = state.cells[i]!.value!;
    rec.record({
      type: 'move', title: `newData[${i}] = L->data[${i}];`,
      description: `只复制第 ${i + 1} 个元素 ${value}。旧数组和 L.data 仍在原处。`,
      codeLine: L.growMove, variables: [indexVar('i', i), ptrVar('L.data', oldAddr, 'arr'), ptrVar('newData', newArrAddr, 'arrNew')],
      memory: mem.snapshot(), highlight: [`a${i}`], arrayChange: { kind: 'relocate', from: i, to: i, value },
      mutate: (s) => { s.relocation!.cells[i]!.value = value; s.relocation!.copied += 1; },
    });
  }
  mem.freeObject('arr');
  rec.record({
    type: 'free', title: 'free(L->data);', description: '复制结束才释放旧数组。L.data 尚未改接，不能再解引用旧地址。',
    codeLine: L.growFree, memory: mem.snapshot(),
    mutate: (s) => { s.relocation!.oldFreed = true; },
  });
  rec.record({
    type: 'assign', title: 'L->data = newData;', description: '把 L.data 改接到新数组；元素次序保持不变。',
    codeLine: L.growRetarget, memory: mem.snapshot(), variables: [ptrVar('L.data', newArrAddr, 'arrNew')],
    mutate: (s) => { s.cells = s.relocation!.cells; delete s.relocation; },
  });
  rec.record({
    type: 'assign', title: `L->capacity = ${newCap};`, description: '更新容量，扩容完成。动态扩容是顺序存储的扩展，不改变连续存储的性质。',
    codeLine: L.growCapacity, variables: [intVar('L.capacity', newCap)], memory: mem.snapshot(),
    mutate: (s) => { s.capacity = newCap; s.nextAddr = mem.heapTop; },
  });''' + s[b:]
    s = s.replace('if (pos < 0 || pos > state.size)', 'if (!Number.isInteger(pos) || pos < 0 || pos > state.size)')
    s = s.replace('if (pos < 0 || pos >= state.size)', 'if (!Number.isInteger(pos) || pos < 0 || pos >= state.size)')
    s = s.replace("      codeLine: L.insertMove,", "      codeLine: L.insertMove,\n      arrayChange: { kind: 'copy', from: i, to: i + 1, value: moved, position: pos, beforeValue: rec.state.cells[i + 1]!.value },")
    s = s.replace('    codeLine: L.insertWrite,', "    codeLine: L.insertWrite,\n    arrayChange: { kind: 'write', to: pos, value, position: pos, beforeValue: displaced },")
    s = s.replace('    codeLine: L.insertSize,', "    codeLine: L.insertSize,\n    arrayChange: { kind: 'length', position: pos },")
    s = s.replace("${seqListValues(rec.state).join(', ')}]。`,\n    codeLine: L.insertSize", "${rec.state.cells.slice(0, rec.state.size + 1).map((c) => c.value).join(', ')}]。`,\n    codeLine: L.insertSize")
    s = s.replace('      codeLine: L.deleteMove,', "      codeLine: L.deleteMove,\n      arrayChange: { kind: 'copy', from: i + 1, to: i, value: moved, position: pos, beforeValue: rec.state.cells[i]!.value },")
    s = s.replace('    codeLine: L.deleteSize,', "    codeLine: L.deleteSize,\n    arrayChange: { kind: 'length', position: pos },")
    s = s.replace("${seqListValues(rec.state).join(', ')}]。`,\n    codeLine: L.deleteSize", "${rec.state.cells.slice(0, rec.state.size - 1).map((c) => c.value).join(', ')}]。`,\n    codeLine: L.deleteSize")
    # Only the current assignment remains highlighted.
    s = s.replace("        s.cells[i + 1]!.value = moved;", "        for (const cell of s.cells) cell.flags = [];\n        s.cells[i + 1]!.value = moved;")
    s = s.replace("        s.cells[i]!.value = moved;", "        for (const cell of s.cells) cell.flags = [];\n        s.cells[i]!.value = moved;")
    return s

save('core/data-structures/linked-list.ts', linked)
save('core/data-structures/doubly-list.ts', doubly)
save('core/data-structures/seqlist.ts', seq)
print('Updated list pointer snapshots and sequential-list movement traces.')
