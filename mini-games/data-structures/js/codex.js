"use strict";

// 速查页与任务指南共用同一份知识说明，避免玩法与规则各说各话。
G.Codex = (() => {
  const entries = {
    array: {
      rule: "连续存储，先核对 length，再按下标访问。插入从尾向前搬，删除从前向后补。",
      goal: "完成查询、给新货箱腾位、写入并提交长度，再登记出库并紧凑删除。",
      cost: "按下标访问 O(1)；中间插删最坏 O(n)",
      use: "需要频繁按编号读取、数据规模相对稳定的清单。",
      trap: "capacity 是容量，length 才决定哪些下标有效。复制不会自动清空源格。",
      code: "// 插入，0 <= i <= length，且容量足够\nfor (int j = length; j > i; --j)\n    data[j] = data[j - 1];\ndata[i] = x;\n++length;"
    },
    linkedlist: {
      rule: "节点的位置与逻辑顺序无关。next 保存后继地址，沿 head 才能找回整条链。",
      goal: "沿链找到前驱，保住原后继后接入新站，再将退役站摘链、释放并验证路径。",
      cost: "按位置查找 O(n)；已知前驱后插删 O(1)",
      use: "已持有节点引用，且需要频繁局部插入、删除的序列。",
      trap: "先改前驱可能丢失原后继；先 free 再读 next 会访问已释放的内存。",
      code: "// p 是前驱，s 是新节点\ns->next = p->next;\np->next = s;\n// 删除 p 的非空后继 q\nNode *q = p->next;\np->next = q->next;\nfree(q);"
    },
    stack: {
      rule: "后进先出。每个闭括号只与最近一个未闭合的开括号配对。",
      goal: "扫描正常与异常检测包：按符号入栈、配对出栈，或给出正确的异常诊断。",
      cost: "单次 push / pop O(1)；扫描 n 个符号 O(n)",
      use: "括号匹配、函数调用现场、撤销历史、深度优先搜索。",
      trap: "扫描结束仍有开括号并不算成功；栈空时也不能继续出栈。",
      code: "// top 初始为 -1，边界检查后操作\ndata[++top] = opening; // 入栈\nchar opening = data[top--]; // 出栈\n// 每次闭合只检查栈顶，不能跨过它"
    },
    queue: {
      rule: "先进先出。front 指向下一件出队元素，rear 指向下一次写入的位置。",
      goal: "在固定槽位处理补给入队与出队，判断队空和队满，观察 front、rear 取模回绕。",
      cost: "固定容量循环队列入队、出队 O(1)",
      use: "按先后顺序处理任务、缓冲消息、BFS 待扩展队列。",
      trap: "本关采用留一空格约定：MAX 个槽只能同时放 MAX - 1 件。",
      code: "// 先确认未满，再入队\ndata[rear] = x;\nrear = (rear + 1) % MAX;\n// 留一空格区分满与空\nint empty = (front == rear);\nint full = ((rear + 1) % MAX == front);"
    },
    tree: {
      rule: "每个子树都用同一条遍历规则。前序根左右，中序左根右，后序左右根。",
      goal: "保持同一棵树不变，完成三种遍历并对比根节点在访问序列中的位置。",
      cost: "遍历 n 个节点 O(n)；递归辅助空间 O(h)",
      use: "表达层级与包含关系，递归处理文件树、语法树等结构。",
      trap: "普通二叉树不保证有序，因此中序遍历不一定递增。h 是树高。",
      code: "void inorder(const Node *t) {\n    if (t == NULL) return;\n    inorder(t->left);\n    visit(t->value); // 根在左右之间\n    inorder(t->right);\n}"
    },
    graph: {
      rule: "BFS 从队头取出站点，只扩展它的邻接表。新站入队时立即标记已发现。",
      goal: "逐站扩展救援网络，再从终点沿首次发现的前驱回溯出一条最短路线。",
      cost: "邻接表 BFS 为 O(V + E)；辅助空间 O(V)",
      use: "等权道路的最少边数路线、关系网络、层次扩散。",
      trap: "不能从整片已亮区域任意跳站。BFS 的最短路结论只适用于等权或无权边。",
      code: "// u 已从队头取出，v 是它的邻居\nif (!seen[v]) {\n    seen[v] = true; // 入队立即去重\n    dist[v] = dist[u] + 1;\n    parent[v] = u;\n    enqueue(v);\n}"
    },
    hash: {
      rule: "从 key % capacity 出发，冲突后向下一槽探测，越过数组末端就回绕。",
      goal: "建立真实碰撞链，命中与缺失查询，设置墓碑后再次找到后续档案。",
      cost: "负载受控时操作期望 O(1)；最坏 O(n)",
      use: "按键快速查找、去重、索引、缓存中的地址定位。",
      trap: "删除后不能直接标成从未使用的空槽，否则查询可能提前停止，漏掉后续键。",
      code: "// EMPTY 从未使用；DELETED 是墓碑\nint i = key % CAP;\nfor (int k = 0; k < CAP; ++k) {\n    if (state[i] == EMPTY) return -1;\n    if (state[i] == USED && keys[i] == key)\n        return i;\n    i = (i + 1) % CAP;\n}"
    },
    heap: {
      rule: "最小堆让父节点不大于孩子，根总是当前最高优先级任务。数值越小越紧急。",
      goal: "给新任务上浮，派出堆顶后用尾任务补根，再与较小孩子比较并下沉。",
      cost: "查看堆顶 O(1)；插入、弹出 O(log n)",
      use: "需要反复取出最紧急或最小元素的动态任务集合。",
      trap: "堆只保证父子大小关系，整个数组不必排序。下沉时要比较较小的孩子。",
      code: "// 0 起始下标，i > 0 时\nint parent = (i - 1) / 2;\nint left = 2 * i + 1;\nint right = 2 * i + 2;\n// 插入到末尾后上浮；弹出根后下沉"
    }
  };

  function render(id) {
    const level = G.LEVELS.find((item) => item.id === id);
    const entry = entries[id];
    const { icon, action } = G.UI;
    return `<div class="codex-tabs" role="group" aria-label="选择要查阅的结构">${G.LEVELS.map((item) => action(`ui:codex:${item.id}`, `${icon(item.id)}<span>${item.name}</span>`, { kind: "plain", pressed: item.id === id })).join("")}</div>
      <div class="codex-entry district-${id}"><h3>${icon(id)} ${level.name}</h3><p>${G.esc(entry.rule)}</p>
        <dl class="codex-facts"><div><dt>操作成本</dt><dd>${G.esc(entry.cost)}</dd></div><div><dt>典型用途</dt><dd>${G.esc(entry.use)}</dd></div><div><dt>易错提醒</dt><dd>${G.esc(entry.trap)}</dd></div></dl>
        <pre class="quiz-code" tabindex="0" aria-label="${level.name}速查 C 代码"><code>${G.hiC(entry.code)}</code></pre>
      </div>`;
  }

  function guide(id, mode) {
    const entry = entries[id];
    const rules = mode === "adventure"
      ? "完成实操并提交复盘获得一星；复盘全对再获一星；实操无失误且未使用提示再获一星。主线失误保留进度，不会强制重来。"
      : mode === "daily" ? "每日挑战有三次失误机会，不提供提示或演示。同一天的题面固定，完成实操后提交成绩。"
        : "自由实验不计成绩。点击、触控或键盘都可操作；可撤销、重置同题，或演示下一步。换一组才重新生成输入。";
    return `<p class="dialog-intro">${G.esc(entry.goal)}</p><div class="guide-rule">${G.UI.icon("info")}<p>${G.esc(entry.rule)}</p></div><p class="dialog-intro">${rules}</p><p class="guide-warning">${G.esc(entry.trap)}</p>`;
  }

  return { render, guide };
})();
