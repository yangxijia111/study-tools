/**
 * 术语表（Glossary）：集中管理全部术语解释；UI 不内嵌术语文案。
 * 渲染层经 <TermTip> 弹出解释，不离开当前页面。
 */

export interface GlossaryTerm {
  /** 短 id（用于内联标记与路由） */
  id: string;
  /** 中文术语名 */
  term: string;
  /** 英文名 */
  en: string;
  /** 简洁解释（1–3 句） */
  definition: string;
  /** 延伸阅读：一句话示例或补充 */
  example?: string;
  /** 相关算法 id */
  related?: string[];
}

export const GLOSSARY_TERMS: GlossaryTerm[] = [
  { id: 'pivot', term: '基准值（pivot）', en: 'pivot', definition: '快速排序每轮分区选定的参照元素。小于它的放左边，大于它的放右边，一轮结束后它就落在最终位置。', example: '本平台的快排取区间末元素作为 pivot。', related: ['quick-sort'] },
  { id: 'stack', term: '栈', en: 'stack', definition: '后进先出（LIFO）的线性结构：只能在栈顶插入（push）和取出（pop）。', example: '函数调用栈、浏览器的后退都是栈。', related: ['stack'] },
  { id: 'queue', term: '队列', en: 'queue', definition: '先进先出（FIFO）的线性结构：从队尾入队（enqueue），从队头出队（dequeue）。', example: '排队买票、打印任务队列。', related: ['queue', 'bfs'] },
  { id: 'fifo', term: '先进先出', en: 'FIFO — First In, First Out', definition: '最先进入的元素最先离开。队列遵循这一规则。', related: ['queue'] },
  { id: 'lifo', term: '后进先出', en: 'LIFO — Last In, First Out', definition: '最后进入的元素最先离开。栈遵循这一规则。', related: ['stack'] },
  { id: 'recursion', term: '递归', en: 'recursion', definition: '函数直接或间接调用自身的技巧。每个递归都需要基准情形（终止条件）和递归情形。', example: '阶乘：n! = n × (n-1)!。', related: ['factorial', 'fibonacci-recursion'] },
  { id: 'base-case', term: '基准情形', en: 'base case', definition: '递归函数中不再继续调用自身、直接返回结果的条件。没有基准情形的递归会无限调用直到栈溢出。', example: 'fact(n) 的基准情形是 n ≤ 1 时返回 1。', related: ['factorial'] },
  { id: 'visited', term: '已访问', en: 'visited', definition: '图/树遍历中已被处理过的节点。记录 visited 可以避免重复访问和死循环。', related: ['bfs', 'dfs'] },
  { id: 'frontier', term: '边界（frontier）', en: 'frontier', definition: '已被发现但尚未访问的节点集合。BFS 用队列、DFS 用栈管理 frontier 的取出顺序。', related: ['bfs', 'dfs', 'dijkstra'] },
  { id: 'relaxation', term: '松弛', en: 'relaxation', definition: '最短路算法的核心操作：如果「经过当前节点到邻居」的路径比邻居当前记录的距离更短，就更新它。', example: 'dist[v] = min(dist[v], dist[u] + w(u,v))。', related: ['dijkstra'] },
  { id: 'distance', term: '距离（distance）', en: 'distance', definition: '图算法中从起点到某节点的（最短）路径总权重。未确定前显示 ∞。', related: ['dijkstra', 'bfs'] },
  { id: 'predecessor', term: '前驱', en: 'predecessor', definition: '最短路径上某节点的上一个节点。不断回溯前驱即可还原完整路径。', related: ['dijkstra', 'bfs'] },
  { id: 'heap', term: '堆', en: 'heap', definition: '满足「父节点 ≥（或 ≤）子节点」的完全二叉树，用数组存储。最大堆的堆顶是最大值，用于堆排序和优先队列。', related: ['heap-sort'] },
  { id: 'stable-sort', term: '稳定性', en: 'stable sort', definition: '相等的元素在排序后保持原有相对顺序，则称该排序是稳定的。归并/插入/冒泡稳定，选择/快排/堆排序不稳定。', related: ['merge-sort', 'quick-sort'] },
  { id: 'in-place', term: '原地', en: 'in-place', definition: '只用常数级额外空间（O(1)）在原数组上完成排序。冒泡、插入、选择、快排、堆排序都是原地排序；归并不是。', related: ['bubble-sort', 'quick-sort', 'merge-sort'] },
  { id: 'time-complexity', term: '时间复杂度', en: 'time complexity', definition: '算法执行步数随输入规模 n 增长的趋势，用大 O 记号表示，如 O(n log n)。区分最好/平均/最坏三种情况。', related: ['linear-search', 'merge-sort'] },
  { id: 'space-complexity', term: '空间复杂度', en: 'space complexity', definition: '算法运行所需额外存储空间随输入规模 n 的增长趋势，含辅助数组与递归调用栈。', related: ['merge-sort', 'fibonacci-recursion'] },
  { id: 'dp-state', term: 'DP 状态', en: 'DP state', definition: '动态规划中「子问题的精确描述」，通常是 dp 表的一个下标（如 dp[i][w] = 前 i 件物品、容量 w 的最优解）。定义好状态与转移方程就完成了 DP 设计的大半。', related: ['fib-dp', 'knapsack'] },
  { id: 'backtracking', term: '回溯', en: 'backtracking', definition: '系统性搜索解空间的框架：每层做一个选择并深入，发现冲突就撤销（回退）换下一个选择。', example: 'N 皇后逐行放皇后，冲突就换列。', related: ['n-queens'] },
  { id: 'branch', term: '分支', en: 'branch', definition: '搜索/递归过程中一个决策点分出的不同走向。分支因子越大，搜索空间增长越快。', related: ['n-queens', 'fibonacci-recursion'] },
  { id: 'node', term: '节点', en: 'node', definition: '图或树的基本单元，存放数据；节点之间用边连接。', related: ['bfs', 'bst-operations'] },
  { id: 'edge', term: '边', en: 'edge', definition: '连接两个节点的关系，可以带方向（有向图）和权重（如路程、耗时）。', related: ['dijkstra', 'bfs'] },
  { id: 'call-stack', term: '调用栈', en: 'call stack', definition: '记录「哪些函数正在执行」的栈。每调用一次压入一帧，返回时弹出；递归深度就是栈的最大高度。', related: ['factorial', 'hanoi'] },
  { id: 'comparison-sort', term: '比较排序', en: 'comparison sort', definition: '通过比较两个元素大小决定顺序的排序。任何比较排序最快也只能 O(n log n)。', related: ['bubble-sort', 'merge-sort'] },
  { id: 'greedy', term: '贪心', en: 'greedy', definition: '每步都选当前看起来最优的策略，不回头。Dijkstra 的「每次定型最近节点」就是贪心；并非所有问题贪心都能得到全局最优。', related: ['dijkstra', 'selection-sort', 'prim'] },
  { id: 'dag', term: '有向无环图（DAG）', en: 'directed acyclic graph', definition: '边都有方向、且沿边走不会回到起点的图。「无环」使它存在拓扑序，这是课程表、构建依赖等调度问题的基础模型。', example: '课程先修关系：数据结构 ← 程序设计基础，不会互相成为对方的前置。', related: ['topo-sort'] },
  { id: 'indegree', term: '入度 / 出度', en: 'in-degree / out-degree', definition: '有向图中指向某节点的边数是它的入度，从它指出去的边数是出度。入度 = 前置依赖数量。', example: '拓扑排序反复取入度 0 的节点输出。', related: ['topo-sort'] },
  { id: 'topological-order', term: '拓扑序', en: 'topological order', definition: 'DAG 节点的一个线性排列，保证每条边 u→v 都满足 u 在 v 之前。拓扑序通常不唯一：同一时刻多个入度 0 的节点选谁都合法。', example: '穿衣服的顺序：袜子 → 鞋，但袜子和上衣谁先都行。', related: ['topo-sort'] },
  { id: 'mst', term: '最小生成树', en: 'minimum spanning tree (MST)', definition: '连通图的生成树中边权总和最小的一棵。生成树恰好用 V−1 条边连通全部 V 个节点且无环。', example: '用最少的电缆把所有村庄连通（电缆总价最低）。', related: ['prim'] },
  { id: 'cut-edge', term: '割边', en: 'cut edge', definition: '连接「树内」与「树外」两个集合的边。Prim 每轮在全部割边中选权重最小的一条；割边性质保证这个贪心选择可以出现在某棵最小生成树中。', related: ['prim'] },
  { id: 'hash-function', term: '哈希函数', en: 'hash function', definition: '把任意键直接映射为存储位置（桶下标）的函数：h(k) = 计算值 mod 桶数。好哈希让键均匀散布；本平台用「字符编码之和 mod m」做教学演示。', related: ['hash-table'] },
  { id: 'hash-collision', term: '哈希冲突', en: 'hash collision', definition: '不同的键被哈希函数映射到同一个桶。冲突不可避免（桶数有限、键无穷多），处理方式决定最坏性能：链地址法挂链、开放寻址法向后找空位。', example: "'cat' 与 'act' 字符和相同（312），落到同一桶。", related: ['hash-table'] },
  { id: 'separate-chaining', term: '链地址法', en: 'separate chaining', definition: '冲突处理策略：每个桶挂一条链，落进同一桶的键按顺序排队。插入/查找/删除都是「定位桶 + 链上顺序操作」，平均 O(1)、最坏 O(n)（全部挤一条链）。', related: ['hash-table'] },
  { id: 'load-factor', term: '装填因子', en: 'load factor', definition: '已存键数 ÷ 桶数，衡量哈希表拥挤程度。因子越大链越长、操作越慢，工程实现超过阈值（如 0.75）就扩容并重新散布全部键。', related: ['hash-table'] },
  { id: 'priority-queue', term: '优先队列', en: 'priority queue', definition: '不是先进先出，而是「优先级最高的先出」的队列。用堆实现后插入和取出都是 O(log n)，查看最高优先级 O(1)。', example: '急诊室：病重的先看，不是先到的先看。', related: ['heap-pq'] },
  { id: 'sift', term: '上滤 / 下滤', en: 'sift up / sift down', definition: '堆恢复性质的两个基本动作：上滤——新元素在堆尾与父节点比，子大则交换一路上浮；下滤——堆顶空出后与较大孩子比，父小则交换一路下沉。两者最多走树高 log n 层。', related: ['heap-pq', 'heap-sort'] },
  { id: 'disjoint-set', term: '并查集', en: 'disjoint set union (DSU)', definition: '维护互不相交集合的结构：find(x) 找 x 所在集合的代表元（根），union(a,b) 合并两个集合。路径压缩 + 按大小合并后单次操作均摊近 O(1)。', example: '好友关系传递：A-B、B-C 相连后，A 与 C 也同组。', related: ['union-find', 'kruskal'] },
  { id: 'path-compression', term: '路径压缩', en: 'path compression', definition: '并查集 find 的优化：找到根后把沿途节点全部直接挂到根下，把长链压扁。下次这些节点 find 几乎一步到根，越用越快。', related: ['union-find'] },
  { id: 'subsequence', term: '子序列', en: 'subsequence', definition: '保持相对顺序（可跳过字符）得到的序列：ace 是 abcde 的子序列，aec 不是（顺序变了）。LCS 求两个序列共有的最长子序列。', related: ['lcs'] },
  { id: 'edit-distance-term', term: '编辑距离', en: 'edit distance (Levenshtein)', definition: '把一个字符串变成另一个所需的最少单字符操作数（插入/删除/替换各计 1）。kitten → sitting 需 3 步，是拼写检查与 DNA 比对的基础度量。', related: ['edit-distance'] },
];

export function getTerm(id: string): GlossaryTerm | undefined {
  return GLOSSARY_TERMS.find((t) => t.id === id);
}

/** 术语 id 合法性（内联标记校验用） */
export function isTermId(id: string): boolean {
  return GLOSSARY_TERMS.some((t) => t.id === id);
}
