/**
 * 题库：P13 新增算法——哈希表 / 堆 / 并查集 / Kruskal / LCS / 编辑距离。
 */
import type { QuizQuestion } from '../types';

const byId = <T extends Record<string, unknown>>(id: string, rest: T) => ({ id, ...rest });

export const ADVANCED_ALGO_QUESTIONS: QuizQuestion[] = [
  // ---- 哈希表 ----
  {
    ...byId('hash-1', {
      algorithmId: 'hash-table',
      category: 'concept' as const,
      type: 'single' as const,
      question: '哈希表「平均 O(1) 查找」的来源是？',
      options: [
        '哈希函数一步算出键所在的桶，只需再在桶内链上做少量比较',
        '它内部维护了排序数组，每次二分',
        '它把所有键都遍历一遍找最快的',
        '键必须事先按顺序插入',
      ],
      answer: [0],
      explanation: '哈希函数直接把键映射到桶下标（O(1) 计算）；只要键分布均匀、链不长，链上比较次数是常数级。最坏情况（全部冲突挂一条链）退化为 O(n)。',
      difficulty: 1 as const,
      tags: ['hash', 'complexity'],
    }),
  },
  {
    ...byId('hash-2', {
      algorithmId: 'hash-table',
      category: 'mechanism' as const,
      type: 'single' as const,
      question: "本平台 h(k) = 字符码之和 mod 8。'cat'（99+97+116=312）与下面哪个键会冲突（落到同一桶）？",
      options: ['act（97+99+116=312）', 'dog（100+111+103=314）', 'bird（98+105+114+100=417）', 'cow（99+111+119=329）'],
      answer: [0],
      explanation: '哈希值只看字符码之和：anagram（字母重排）的和完全相同，必然冲突。链地址法把它们挂进同一条链，不影响正确性，只多几次链上比较。',
      difficulty: 2 as const,
      tags: ['hash', 'collision', 'trace'],
    }),
  },
  {
    ...byId('hash-3', {
      algorithmId: 'hash-table',
      category: 'concept' as const,
      type: 'single' as const,
      question: '链地址法处理冲突的方式是？',
      options: [
        '冲突的键挂到同一桶的链表上',
        '冲突时换一个桶重新计算',
        '冲突时覆盖旧键',
        '冲突时直接报错',
      ],
      answer: [0],
      explanation: '链地址法（separate chaining）：每个桶是一条链，落进同一桶的键在链上排队。「换桶重试」是开放寻址法的思路。',
      difficulty: 1 as const,
      tags: ['hash', 'chaining'],
    }),
  },
  {
    ...byId('hash-4', {
      algorithmId: 'hash-table',
      category: 'complexity' as const,
      type: 'judge' as const,
      question: '哈希表查找一定比二分查找快。',
      options: ['对', '不对'],
      answer: [1],
      explanation: '平均意义下哈希 O(1) 优于二分 O(log n)，但哈希最坏退化到 O(n)（冲突集中），且二分支持范围查询、哈希不支持。没有绝对的「一定快」。',
      difficulty: 2 as const,
      tags: ['hash', 'complexity'],
    }),
  },

  // ---- 堆 / 优先队列 ----
  {
    ...byId('heap-pq-1', {
      algorithmId: 'heap-pq',
      category: 'concept' as const,
      type: 'single' as const,
      question: '大顶堆「堆顶是最大值」由哪条性质保证？',
      options: [
        '每个父节点 ≥ 它的孩子（沿任何路径向上都不减）',
        '数组已完全有序',
        '左孩子一定大于右孩子',
        '新元素只能从堆顶进入',
      ],
      answer: [0],
      explanation: '堆只要求局部父子有序（父 ≥ 子），不要求左右孩子之间有序、更不要求整体有序。但这条局部性质传递到根：任何节点 ≤ 它的所有祖先 ≤ 根。',
      difficulty: 1 as const,
      tags: ['heap', 'concept'],
    }),
  },
  {
    ...byId('heap-pq-2', {
      algorithmId: 'heap-pq',
      category: 'mechanism' as const,
      type: 'single' as const,
      question: '往大顶堆插入一个很大的新元素，它会经历什么过程？',
      options: [
        '先放到堆尾，再与父节点比、子大则交换，一路上浮（上滤）',
        '直接放到堆顶',
        '从头到尾扫描找合适位置',
        '把所有元素下移一格给它腾位',
      ],
      answer: [0],
      explanation: '插入必须先保持完全二叉树形态（新节点只能是堆尾），再上滤恢复堆性质。树高 log n，所以插入 O(log n)。',
      difficulty: 1 as const,
      tags: ['heap', 'sift-up'],
    }),
  },
  {
    ...byId('heap-pq-3', {
      algorithmId: 'heap-pq',
      category: 'mechanism' as const,
      type: 'single' as const,
      question: '取出堆顶后为什么要把「堆尾元素」补到堆顶再下滤？',
      options: [
        '为了保持完全二叉树形态：删除堆尾不会留下中间空洞',
        '堆尾元素一定最小',
        '随机选择，替换谁都一样',
        '为了让数组自动排序',
      ],
      answer: [0],
      explanation: '完全二叉树必须连续存储无空洞，唯一能安全删除的位置是堆尾。把它补到 a[0] 后形态恢复，再下滤把大的孩子换上来，恢复堆性质。',
      difficulty: 2 as const,
      tags: ['heap', 'sift-down', 'mechanism'],
    }),
  },
  {
    ...byId('heap-pq-4', {
      algorithmId: 'heap-pq',
      category: 'complexity' as const,
      type: 'single' as const,
      question: 'Floyd 自底向上建堆（对每个内部节点下沉）的总时间是？',
      options: ['O(n)', 'O(n log n)', 'O(n²)', 'O(log n)'],
      answer: [0],
      explanation: '大多数节点在底层、下沉距离极短（一半节点只沉 0 层、四分之一最多 1 层……），求和收敛到 O(n)。比逐个插入建堆的 O(n log n) 更快。',
      difficulty: 3 as const,
      tags: ['heap', 'complexity', 'build-heap'],
    }),
  },

  // ---- 并查集 ----
  {
    ...byId('union-find-1', {
      algorithmId: 'union-find',
      category: 'concept' as const,
      type: 'single' as const,
      question: '并查集中「find(x)」返回的是什么？',
      options: [
        'x 所在集合的代表元（树的根）',
        'x 的直接父节点',
        '集合的大小',
        'x 在数组中的下标',
      ],
      answer: [0],
      explanation: 'find 沿 parent 链一路上行到根，根即集合的代表元。判断「a、b 是否同组」= 比较 find(a) 与 find(b) 是否相同。',
      difficulty: 1 as const,
      tags: ['union-find', 'find'],
    }),
  },
  {
    ...byId('union-find-2', {
      algorithmId: 'union-find',
      category: 'mechanism' as const,
      type: 'single' as const,
      question: '路径压缩做了什么？',
      options: [
        'find 结束后把沿途节点直接挂到根下，压扁长链',
        '把所有集合合并成一个',
        '删除多余的节点',
        '把树旋转成链',
      ],
      answer: [0],
      explanation: '压缩只改沿途节点的父指针（全部指向根），不改变集合的划分。效果是树越来越扁，下次 find 几乎一步到根——配合按大小合并，单次操作均摊近 O(1)。',
      difficulty: 2 as const,
      tags: ['union-find', 'path-compression'],
    }),
  },
  {
    ...byId('union-find-3', {
      algorithmId: 'union-find',
      category: 'concept' as const,
      type: 'single' as const,
      question: '「按大小合并」（小树根挂到大树根下）的目的是？',
      options: [
        '控制树高不超过 O(log n)',
        '让代表元总是编号最小的节点',
        '减少元素个数',
        '让 find 不再需要沿链上行',
      ],
      answer: [0],
      explanation: '随机挂接可能把树挂成链（高 O(n)）。始终小挂大时，节点每被挂深一层，所在集合至少翻倍，所以树高 ≤ log₂n。',
      difficulty: 2 as const,
      tags: ['union-find', 'union-by-size'],
    }),
  },
  {
    ...byId('union-find-4', {
      algorithmId: 'union-find',
      category: 'trace' as const,
      type: 'single' as const,
      question: '依次执行 union(1,2)、union(2,3) 后（无路径压缩、按大小合并，同大小时前一棵树挂到后一棵树下），find(3) 的结果是？',
      options: ['1', '2', '3', '0'],
      answer: [1],
      explanation:
        'union(1,2)：两棵单元素树同大小，按本平台约定前者挂到后者，根为 2。union(2,3)：find(2)=2，3 所在的单元素树更小，挂到根 2 下。三个元素同属以 2 为根的集合，故 find(3)=2。',
      difficulty: 2 as const,
      tags: ['union-find', 'trace'],
    }),
  },

  // ---- Kruskal ----
  {
    ...byId('kruskal-1', {
      algorithmId: 'kruskal',
      category: 'concept' as const,
      type: 'single' as const,
      question: 'Kruskal 考察边时的「弃边」条件是？',
      options: [
        '这条边的两端已经连通（再接入会成环）',
        '这条边权重太大',
        '这条边连接了叶子节点',
        '已选边数超过了节点数',
      ],
      answer: [0],
      explanation: '按权重升序逐条尝试：只要两端不在同一连通分量（并查集 find 不同根）就接入；已同根则再连必成环，而树不允许环。权重本身不影响是否成环。',
      difficulty: 1 as const,
      tags: ['kruskal', 'mst', 'cycle'],
    }),
  },
  {
    ...byId('kruskal-2', {
      algorithmId: 'kruskal',
      category: 'mechanism' as const,
      type: 'single' as const,
      question: 'Kruskal 与 Prim 的核心区别是？',
      options: [
        'Kruskal 从边出发贪心（维护森林合并），Prim 从点出发贪心（一棵树长割边）',
        'Kruskal 只能用于有向图',
        'Prim 不能处理带权图',
        '两者得到的总权重一定不同',
      ],
      answer: [0],
      explanation: '两种贪心殊途同归：同一张连通图上两者的最小生成树总权重相同（树形可能不同）。Kruskal 需要排序边 O(E log E)，稀疏图占优；Prim 适合稠密图。',
      difficulty: 2 as const,
      tags: ['kruskal', 'prim', 'mst'],
    }),
  },
  {
    ...byId('kruskal-3', {
      algorithmId: 'kruskal',
      category: 'complexity' as const,
      type: 'single' as const,
      question: 'Kruskal 的时间复杂度由哪一步主导？',
      options: ['把边按权重排序 O(E log E)', '并查集的 find/union 操作', '遍历节点 O(V)', '画生成树'],
      answer: [0],
      explanation: '排序 O(E log E) 是主导；之后每条边只做一两次近 O(1) 的并查集判断。所以 Kruskal = O(E log E)。',
      difficulty: 2 as const,
      tags: ['kruskal', 'complexity'],
    }),
  },
  {
    ...byId('kruskal-4', {
      algorithmId: 'kruskal',
      category: 'trace' as const,
      type: 'single' as const,
      question: 'Kruskal 什么时候可以提前结束？',
      options: [
        '已接入 V−1 条边（再接必成环）',
        '考察完一半的边',
        '所有节点都被访问过',
        '总权重超过某个阈值',
      ],
      answer: [0],
      explanation: '生成树恰好 V−1 条边：选满即连通全部 V 个节点，剩余边全部会成环，无需再考察。',
      difficulty: 1 as const,
      tags: ['kruskal', 'mst'],
    }),
  },

  // ---- LCS ----
  {
    ...byId('lcs-1', {
      algorithmId: 'lcs',
      category: 'concept' as const,
      type: 'single' as const,
      question: '「子序列」和「子串」的区别是？',
      options: [
        '子序列可以跳字符但保持相对顺序；子串必须连续',
        '子序列必须连续；子串可以跳',
        '两者完全相同',
        '子序列只能取一半长度',
      ],
      answer: [0],
      explanation: 'ace 是 abcde 的子序列（跳过 b、d）但不是子串；bcd 既是子序列也是子串。LCS 求的是最长公共子序列（可跳字符）。',
      difficulty: 1 as const,
      tags: ['lcs', 'subsequence'],
    }),
  },
  {
    ...byId('lcs-2', {
      algorithmId: 'lcs',
      category: 'mechanism' as const,
      type: 'single' as const,
      question: 'LCS 填表时若 a[i] = b[j]（字符相等），dp[i][j] 应该取？',
      options: [
        'dp[i-1][j-1] + 1（该字符计入公共子序列）',
        'max(dp[i-1][j], dp[i][j-1])',
        'dp[i-1][j-1]',
        'dp[i][j-1] + 1',
      ],
      answer: [0],
      explanation: '字符相等时最优策略一定是「用它」：左上角的最长公共子序列接上这个字符，长度 +1。max(上, 左) 只在不等时使用。',
      difficulty: 2 as const,
      tags: ['lcs', 'dp', 'transition'],
    }),
  },
  {
    ...byId('lcs-3', {
      algorithmId: 'lcs',
      category: 'trace' as const,
      type: 'single' as const,
      question: "'abc' 与 'ac' 的最长公共子序列长度是？",
      options: ['2（"ac"）', '1', '3', '0'],
      answer: [0],
      explanation: "'ac' 整体都是 'abc' 的子序列（跳过 b）。dp 表：相等字符沿对角线 +1，最终 dp[3][2] = 2。",
      difficulty: 1 as const,
      tags: ['lcs', 'trace'],
    }),
  },

  // ---- 编辑距离 ----
  {
    ...byId('edit-distance-1', {
      algorithmId: 'edit-distance',
      category: 'concept' as const,
      type: 'single' as const,
      question: '编辑距离统计的三种操作是？',
      options: [
        '插入、删除、替换（每个单字符操作计 1 步）',
        '插入、删除、交换任意两字符',
        '复制、粘贴、剪切',
        '旋转、翻转、移位',
      ],
      answer: [0],
      explanation: 'Levenshtein 距离只允许插入/删除/替换单个字符，各计 1 步。kitten → sitting：替换 k→s、替换 e→i、插入 g，共 3 步。',
      difficulty: 1 as const,
      tags: ['edit-distance', 'concept'],
    }),
  },
  {
    ...byId('edit-distance-2', {
      algorithmId: 'edit-distance',
      category: 'mechanism' as const,
      type: 'single' as const,
      question: '填表时若 a[i] ≠ b[j]，dp[i][j] 应该取？',
      options: [
        '1 + min(对角, 上, 左)——替换、删除、插入三种操作挑最便宜',
        '1 + dp[i-1][j-1] 一定是替换',
        'max(上, 左)',
        'dp[i-1][j-1]，无需操作',
      ],
      answer: [0],
      explanation: '不等时三种走法各对应一个依赖格：替换=对角+1、删除 a[i]=上+1、插入 b[j]=左+1，取最小。选哪种由回溯还原脚本时呈现。',
      difficulty: 2 as const,
      tags: ['edit-distance', 'dp', 'transition'],
    }),
  },
  {
    ...byId('edit-distance-3', {
      algorithmId: 'edit-distance',
      category: 'trace' as const,
      type: 'single' as const,
      question: "把 'abc' 变成空串 '' 的编辑距离是？",
      options: ['3（删除 a、b、c）', '0', '1', '2'],
      answer: [0],
      explanation: '边界行 dp[i][0] = i：把前 i 个字符全删掉需 i 步。对称地 dp[0][j] = j（全插入）。这是填表的基准情形。',
      difficulty: 1 as const,
      tags: ['edit-distance', 'base-case', 'trace'],
    }),
  },
  {
    ...byId('edit-distance-4', {
      algorithmId: 'edit-distance',
      category: 'concept' as const,
      type: 'judge' as const,
      question: '编辑距离 d(a, b) 与 d(b, a) 一定相等（对称性）。',
      options: ['对', '不对'],
      answer: [0],
      explanation: '每种变换都有代价相同的逆变换（插入↔删除、替换↔替换），所以距离对称。LCS 同理：lcs(a,b) = lcs(b,a)。',
      difficulty: 2 as const,
      tags: ['edit-distance', 'property'],
    }),
  },
];
