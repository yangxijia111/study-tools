"use strict";

// 城市委托只提供题库、会话和独立进度；界面与主线解锁由调用方负责。
G.Contracts = (() => {
  const labels = {
    array: "顺序表", linkedlist: "链表", stack: "栈", queue: "队列",
    tree: "树", graph: "图 + BFS", hash: "哈希表", heap: "最小堆（优先队列）"
  };
  const options = (...ids) => ids.map((id) => Object.freeze({ id, label: labels[id] }));
  const CARDS = Object.freeze([
    {
      id: "locker-direct-read", title: "货柜直达", client: "仓储区 · 货柜服务台",
      prompt: "货柜固定编号为 0 到 n - 1，每个编号恰好对应一格。值班期间不插入、不删除，也不额外建立编号索引。收到一个已确认有效的编号后，要按这个编号一次定位并读取记录，选哪种基础结构？",
      options: options("array", "linkedlist", "hash", "heap"), answer: "array",
      why: "编号本身就是下标。连续存储可以直接算出目标位置，不必沿链找节点，也不必再维护一份键索引。",
      cost: "编号是有效下标、每格记录大小固定时，单次读取 O(1)；这不代表中间插删也只要 O(1)。",
      takeaway: "连续编号能直接当下标时，先考虑顺序表的直接访问。", levelId: "array"
    },
    {
      id: "shuttle-splice", title: "接入临时站", client: "星轨区 · 线路维护队",
      prompt: "线路按行驶顺序串接站点，已有节点引用必须保持有效。维护员已经持有插入位置的前驱节点引用，新站节点也已分配。只需把新站接在前驱之后，保留其余站点次序，不查询第几个站，也不移动其他记录。选哪种结构？",
      options: options("array", "linkedlist", "queue", "hash"), answer: "linkedlist",
      why: "已知前驱后，只要先让新站指向旧后继，再让前驱指向新站。其余节点不搬家，原有引用仍然有效。",
      cost: "前驱已知且新节点已分配时，局部接入只改常数条链接，为 O(1)；从头查找前驱仍可能需要 O(n)。",
      takeaway: "先区分找位置与改链接；已知前驱的局部插删适合链表。", levelId: "linkedlist"
    },
    {
      id: "blueprint-undo", title: "撤回规划笔", client: "规划区 · 地图编辑室",
      prompt: "规划员连续修改地图。每次撤销必须先恢复最近一次尚未撤回的修改，再撤销更早的一次；不提供重做，也不能跳过中间修改。每条撤销记录大小固定且已准备好，怎样保存这段操作历史最合适？",
      options: options("stack", "queue", "heap", "hash"), answer: "stack",
      why: "最近发生的修改必须最先撤回，正好是后进先出。保存新记录时入栈，撤销时只取栈顶，不必搜索整段历史。",
      cost: "记录大小固定、预留容量充足时，压入或弹出一条撤销记录 O(1)；实际恢复地图的业务耗时另计。",
      takeaway: "只能从最新一步向前退的历史，用栈表达撤回顺序。", levelId: "stack"
    },
    {
      id: "civic-print", title: "公平打印单", client: "市民中心 · 自助打印台",
      prompt: "所有打印工单优先级相同，要求严格按提交先后打印。新单只能追加到等待序列末尾，每次取出等得最久的一单，不插队、不撤单。要直接表达这条调度规则，选哪种结构？",
      options: options("queue", "stack", "heap", "hash"), answer: "queue",
      why: "新单进队尾，下一单从队头取，等待顺序就不会颠倒。这条规则无需额外维护优先级或按键查找。",
      cost: "使用容量足够的循环队列，或同时维护头尾引用的链式队列，单次入队、出队均为 O(1)。",
      takeaway: "优先级相同且先来先服务时，用先进先出的队列。", levelId: "queue"
    },
    {
      id: "district-hierarchy", title: "汇总楼宇档案", client: "档案区 · 楼宇管理处",
      prompt: "楼宇档案从一个总目录向下分层，每个条目只能属于一个父目录，子条目数量不限；不存在循环引用或共享子目录，层级形状任意，也不保证平衡或有序。现在要逐层保存包含关系，并递归汇总每个目录的全部子项，选哪种结构？",
      options: options("tree", "graph", "heap", "array"), answer: "tree",
      why: "单一父目录、没有环的包含关系自然形成树。对每个子树重复同一条汇总规则即可；它不是有序查找树，也不限制每个节点只有两个孩子。",
      cost: "每个条目只处理一次且合并每项为常数工作时，遍历 n 个条目 O(n)；逐个递归处理孩子的辅助空间 O(h)，h 为树高。",
      takeaway: "任意形状的层级关系也能用树；递归成本要看节点数与树高。", levelId: "tree"
    },
    {
      id: "rescue-shortest-hops", title: "最少换站救援", client: "救援区 · 站点联络台",
      prompt: "救援站之间的道路可以交叉、成环，每条路都耗时一单位，路线只比较经过的道路条数。已给出各站的邻接表，要从起点找到通往目标的一条最少步路线。这里选择的是完整的网络模型与搜索方案，不是搜索内部的辅助容器，选哪一项？",
      options: options("graph", "queue", "tree", "heap"), answer: "graph",
      why: "道路网络需要图来表达，BFS 按距离一层层扩展，首次发现目标时就得到最少边数。队列只是 BFS 的待扩展容器，不能单独表达整张路网。",
      cost: "各边等权、使用邻接表且入队时标记已发现时，BFS 最坏 O(V + E)，辅助空间 O(V)；V 是站点数，E 是道路数。",
      takeaway: "等权网络求最少步可用图 + BFS；不能把辅助队列当成完整方案。", levelId: "graph"
    },
    {
      id: "archive-key-lookup", title: "按单号调档", client: "档案区 · 工单查询窗口",
      prompt: "工单以不连续的字符串单号唯一标识，单号长度有固定上限。窗口频繁按完整单号查找或更新一份档案，不做前缀、区间或排序查询；可以控制负载并处理散列冲突。希望单次按键操作的期望成本不随档案数增长，选哪种结构？",
      options: options("hash", "array", "tree", "heap"), answer: "hash",
      why: "哈希表把完整单号映射到槽位，并在冲突时继续核对键。这里要的是精确键查询，不是按位置读取或按大小取出。",
      cost: "键长有固定上限、散列分布良好且负载受控时，查询和更新期望 O(1)；冲突严重时最坏 O(n)，并非保证常数时间。",
      takeaway: "按完整键定位优先考虑哈希；期望常数时间需要键长与负载等前提。", levelId: "hash"
    },
    {
      id: "ambulance-min-priority", title: "派出急救队", client: "急救区 · 动态调度塔",
      prompt: "等待救援的工单会持续加入。每单有互不相同的整数优先数，数值越小越紧急；每次派车都必须移除当前优先数最小的一单。只要求反复取最小值，不需要按单号查找或维护全部工单的排序列表，选哪种结构？",
      options: options("heap", "queue", "hash", "array"), answer: "heap",
      why: "最小堆只维护必要的父子大小关系，就能让当前最小优先数留在堆顶。新单加入或旧单派出后局部调整，无需每轮重新排序。",
      cost: "用二叉最小堆、底层容量充足时，查看最小值 O(1)，插入或弹出最小值 O(log n)；不要求整个数组有序。",
      takeaway: "动态集合反复取最小元素，用最小堆维护选择边界。", levelId: "heap"
    },
    {
      id: "sensor-window-range", title: "截取巡检读数", client: "巡检区 · 传感器值班室",
      prompt: "一批读数已按互不相同的时间戳递增排好序，整个班次只读、不插删，也不建立额外索引。查询频繁要求输出某段时间内的全部 k 条读数，并保持时间顺序。希望先二分定位边界，再连续读取结果，应选哪种基础存储结构？",
      options: options("array", "linkedlist", "hash", "heap"), answer: "array",
      why: "有序顺序表能按中间下标直接读取，适合二分定位。找到左右边界后顺序读出 k 条即可；哈希表的精确键查询不能代替有序区间查询。",
      cost: "数据已经有序且班次内只读时，二分定位边界 O(log n)，输出 k 条 O(k)，合计 O(log n + k)；不包含事先排序的成本。",
      takeaway: "精确键查询与有序区间查询不同；静态有序数据可用顺序表二分。", levelId: "array"
    },
    {
      id: "telemetry-ring-buffer", title: "轮换播报缓存", client: "广播区 · 设备遥测台",
      prompt: "设备只有固定数量的缓存槽，消息按到达顺序写入，播报时总取最早尚未播报的一条。缓存满后，新消息先淘汰最旧的一条再写入；已腾出的槽位必须循环复用，不能每次整体搬移。这里选择缓存的抽象操作规则，选哪种结构？",
      options: options("queue", "stack", "array", "heap"), answer: "queue",
      why: "写队尾、读或淘汰队头，始终保持先进先出。循环队列能回绕使用空槽；数组可以做它的底层存储，但这里需要表达的是队列规则。",
      cost: "容量固定且大于零、通过头尾下标和元素数区分空满时，入队、出队以及满时淘汰后写入均为 O(1)。",
      takeaway: "先确定访问规则再选底层存储；固定槽位的先进先出可用循环队列。", levelId: "queue"
    },
    {
      id: "checkin-dedup", title: "拦下重复回执", client: "市民中心 · 志愿者签到处",
      prompt: "签到回执持续到达，同一回执可能隔很久重传。每张回执有长度上限固定的字符串标识，需要在本次活动的全部历史中判断是否见过：首次到达才计数，重复到达直接忽略。不要求排序、取最早回执或保存重复次数，内存足够且散列负载受控，选哪种结构？",
      options: options("hash", "queue", "stack", "heap"), answer: "hash",
      why: "用哈希集合保存已见标识，查询存在性后再决定是否插入，就能拦下非相邻的重复回执。只记最近一条或按到达顺序出队都会漏查历史。",
      cost: "键长有固定上限、散列分布良好且负载受控时，单次判重并登记的期望成本 O(1)，最坏 O(n)；n 为不同回执数。",
      takeaway: "需要对全部历史做成员判断时，用集合记录已见键，而不是只维护先后顺序。", levelId: "hash"
    },
    {
      id: "relief-top-k", title: "限额补给榜", client: "补给区 · 申请评估台",
      prompt: "申请流不断到达，评分互不相同且分数越高越优先。名额为可配置的正整数 k，只保留当前评分最高的 k 份申请，并随时读取最低入围分数；满额后只在新分数更高时替换最低入围者。不要求把全部历史排序，额外空间限制为 O(k)，选哪种结构？",
      options: options("heap", "array", "hash", "queue"), answer: "heap",
      why: "对入围的 k 份申请维护最小堆，堆顶就是最弱的入围者。低于门槛的新申请直接丢弃，更高的申请替换堆顶；堆顶不是全体申请中的最高分。",
      cost: "维护至多 k 项的二叉最小堆，读门槛 O(1)，接纳或替换一项 O(log k)，未过门槛的比较 O(1)，额外空间 O(k)；容量已预留。",
      takeaway: "保留最大的 k 项时，可用最小堆守住入围门槛；堆的方向取决于要淘汰谁。", levelId: "heap"
    }
  ].map((card) => Object.freeze({ ...card, options: Object.freeze(card.options) })));

  // 只洗牌副本，题库与同一轮的选项顺序在整个会话中保持不变。
  function shuffle(items, random) {
    const shuffled = items.slice();
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
  }

  function create({ random = Math.random, onlyIds } = {}) {
    const requested = Array.isArray(onlyIds) ? CARDS.filter((card) => onlyIds.includes(card.id)) : [];
    const questions = shuffle(requested.length ? requested : CARDS, random).slice(0, 6)
      .map((card) => Object.freeze({ ...card, options: Object.freeze(shuffle(card.options, random)) }));
    let phase = "briefing";
    let index = 0;
    let result = null;
    let answer = null;
    let claimed = false;
    const answers = [];

    return Object.freeze({
      get phase() { return phase; },
      get index() { return index; },
      get total() { return questions.length; },
      get question() { return questions[index]; },
      get answer() { return answer; },
      get result() { return result; },
      start() {
        if (phase !== "briefing") return false;
        phase = "playing";
        return true;
      },
      choose(choice) {
        if (phase !== "playing" || answer || !questions[index].options.some((option) => option.id === choice)) return null;
        answer = Object.freeze({ choice, correct: choice === questions[index].answer });
        answers.push(Object.freeze({ id: questions[index].id, ...answer }));
        return answer;
      },
      next() {
        if (phase !== "playing" || !answer) return false;
        if (index + 1 < questions.length) {
          index++;
          answer = null;
        } else {
          result = Object.freeze({
            correct: answers.filter((item) => item.correct).length,
            total: questions.length,
            answers: Object.freeze(answers.slice())
          });
          phase = "result";
        }
        return true;
      },
      claim() {
        if (phase !== "result" || claimed) return null;
        claimed = true;
        return result;
      },
      abandon() {
        if (phase === "result" || phase === "abandoned") return false;
        phase = "abandoned";
        return true;
      }
    });
  }

  const KEY = "ds-adventure-contracts-v1";
  const cardsById = new Map(CARDS.map((card) => [card.id, card]));
  const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
  const emptyData = () => ({ mastered: [], best: 0, rounds: 0 });

  function readData(storage) {
    try {
      const text = storage?.getItem(KEY);
      if (typeof text !== "string") return emptyData();
      const raw = JSON.parse(text);
      if (!isObject(raw) || !Array.isArray(raw.mastered) || raw.mastered.length > CARDS.length
        || !integer(raw.best, 0, 6) || !integer(raw.rounds, 0, 9999)) return emptyData();
      const mastered = new Set();
      for (const id of raw.mastered) {
        if (!cardsById.has(id) || mastered.has(id)) return emptyData();
        mastered.add(id);
      }
      return { mastered: [...mastered], best: raw.best, rounds: raw.rounds };
    } catch {
      return emptyData();
    }
  }

  // 汇总分数和逐题标记都只做形状校验，真正对错一律以题库和选项为准。
  function validateResult(result) {
    if (!isObject(result) || !integer(result.total, 1, 6) || !integer(result.correct, 0, result.total)
      || !Array.isArray(result.answers) || result.answers.length !== result.total) return null;
    const seen = new Set();
    const mastered = [];
    for (const answer of result.answers) {
      if (!isObject(answer) || typeof answer.correct !== "boolean" || seen.has(answer.id)) return null;
      const card = cardsById.get(answer.id);
      if (!card || !card.options.some((option) => option.id === answer.choice)) return null;
      seen.add(answer.id);
      if (answer.choice === card.answer) mastered.push(card.id);
    }
    return { total: result.total, mastered, correct: mastered.length };
  }

  function open(storage) {
    let data = readData(storage);
    let writable = false;

    function persist() {
      try {
        if (!storage || typeof storage.setItem !== "function") return writable = false;
        storage.setItem(KEY, JSON.stringify(data));
        writable = true;
      } catch {
        writable = false;
      }
      return writable;
    }

    return Object.freeze({
      get data() { return { mastered: data.mastered.slice(), best: data.best, rounds: data.rounds }; },
      get writable() { return writable; },
      complete(result) {
        const valid = validateResult(result);
        if (!valid) return null;
        // 写入失败仍保留本次内存成绩；不探测或删除任何其他存档键。
        data = {
          mastered: [...new Set([...data.mastered, ...valid.mastered])],
          best: valid.total === 6 ? Math.max(data.best, valid.correct) : data.best,
          rounds: Math.min(9999, data.rounds + 1)
        };
        return { saved: persist() };
      }
    });
  }

  return { CARDS, create, open };
})();
