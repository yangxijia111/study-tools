# P13_ROADMAP.md — 数据结构与算法覆盖补全

## 定位

P12（v1.2.0）完成后，注册表 24 个条目已覆盖初学者主线（排序/搜索/线性结构/树/图/递归/回溯/DP）。P13 以**覆盖补全**为主题，填补四个真实缺口，注册表 24 → **30 个条目**：

1. **哈希表**（链地址法 CRUD）：数据结构维度最大缺口——栈/队列/链表/树/图都有，唯独哈希缺位；面试必问、Map/Set 的底层。
2. **DP 双序列：LCS / 编辑距离**（P12 Known Limitation 5 遗留候选）：DP 目前只有一维序列（fib/背包），双序列二维网格填表 + 回溯是 DP 教学经典第二课。
3. **并查集 + Kruskal MST**（P12 候选）：与 Prim 形成 MST 两算法对照（贪心选边 vs 贪心扩点）；并查集正是 Kruskal 的钥匙，也是连通性问题的通用工具。
4. **堆（优先队列）**：目前只有堆排序，"堆 = 优先队列"的结构本身（上滤/下滤）没有独立条目；Dijkstra 中用到的优先队列需要先被看懂。

非目标（维持 P12 结论）：KMP、AVL/红黑树（初学者定位之外 / 布局成本过高）、后端/账号/云同步。

## 架构决策

| 决策 | 内容 |
| --- | --- |
| 新分类 | CATEGORIES 增加 `hash`（哈希）、`disjoint`（并查集）→ 8 → **10 分类**；hash-table 归 hash，union-find 归 disjoint，heap 归 tree，kruskal 归 graph，lcs/edit-distance 归 dp |
| 新帧类型 | `HashFrame`（桶数组 + 链节点）、`HeapFrame`（完全二叉树 + 数组条带）；DPFrame 增可选 `trace` 字段（双序列回溯路径，向后兼容） |
| 语义扩展 | hash-\*（5 类）、heap-\*（4 类）、uf-\*（4 类）、kruskal-\*（3 类）、dp-fill choice 增 `match`/`max`/`min` + 可选 `via`（依赖方向）、新 `dp-trace` |
| 帧复用 | union-find 复用 TreeFrame（森林视图，元素 1..8）；kruskal 复用 GraphFrame（frontier 显示排序后待定边）；LCS/ED 复用 DPFrame + DPTable |
| Share v2 | 紧凑类型新增 `hsh`/`hep`/`uf`/`dpl`/`dpe`；graph 白名单加 `kruskal`（start 允许空串，同 topo-sort） |
| Challenge | 12 → **15**：hash-ops（结构操作）、heap-siftup（比较/交换）、uf-roots（点根节点）；kruskal 边交互不进挑战（图 UI 只支持点节点） |

## Phase 划分与验收标准

流程约束（同 ROADMAP.md）：每 Phase 完成 `实现 → 测试 → lint → typecheck → build → 文档同步` 后才进入下一 Phase。

### P13-0 规划
- [x] 本文档；ROADMAP.md 增 P13 状态行

### P13-1 哈希表（hash-table，分类 hash）
- [x] registry：`HashInput`（buckets 4–8、initial 键列表、单操作 insert/search/delete）；`hashEntry` 注册（meta/validate/run/defaultInput）
- [x] HashFrame + HashView/HashStateView：桶行 × 链节点 + 哈希函数计算展示
- [x] Generator：哈希计算（字符码和 mod 桶数）→ 定位桶 → 链上逐个比较 → 插入（尾接）/ 命中 / 未命中 / 删除
- [x] semantic：`hash-slot`（计算槽位）、`hash-probe`（链上比较）、`hash-insert`、`hash-found`/`hash-not-found`、`hash-delete`
- [x] HashInputEditor（桶数/初始键/操作）+ Share v2 `hsh` + v1 最小编码
- [x] 单测：金标准（固定键序列 → 槽位/冲突/链序）、确定性、校验拒绝非法输入；属性：插入后查找必命中、slot ∈ [0, buckets)

### P13-2 堆 / 优先队列（heap-pq，分类 tree）
- [x] registry：`HeapInput`（initial 数组建大顶堆、操作 insert/extract/peek）；validate（值域/长度）
- [x] HeapFrame + HeapView/HeapStateView：树布局（下标→坐标）+ 数组条带双视图
- [x] Generator：建堆（Floyd 自底向上下沉）→ insert（入尾 + 上滤）/ extract（取顶 + 尾补顶 + 下滤）/ peek
- [x] semantic：`heap-insert`、`heap-compare`（sift-up/sift-down 父子比较）、`heap-swap`（带 phase）、`heap-extract`、`heap-peek`
- [x] HeapInputEditor + Share v2 `hep`
- [x] 单测：金标准、堆性质不变式（父 ≥ 子全程成立）；属性：连续 extract 输出严格降序、与排序参考一致

### P13-3 并查集（union-find，分类 disjoint）
- [x] registry：`UnionFindInput`（n 2–8、操作序列 union(a,b)/find(a)）
- [x] Generator：find 沿父链上行（每步一帧）→ 路径压缩（挂到根）→ union by size（小树挂大树）；全程 TreeFrame 森林
- [x] semantic：`uf-find-step`、`uf-root`、`uf-union`、`uf-compress`
- [x] UnionFindInputEditor + Share v2 `uf`
- [x] 单测：金标准（固定操作序列）、连通性等价（union 后 find 同根）；属性：随机操作序列后连通分量与参考实现一致

### P13-4 Kruskal MST（分类 graph）
- [x] `GraphAlgorithm` + `'kruskal'`（无向图、无起点）；validate（同 prim 无向约束、start 允许 null）；presets 复用 prim 图
- [x] Generator：边按权重升序（平局按端点字母序）→ 逐边考察（并查集判环）→ 接受/拒绝；frontier = 排序后待定边
- [x] semantic：`edge-sort`（排序完成）、`kruskal-examine`（含 createsCycle）、`kruskal-accept`、`kruskal-reject`
- [x] GraphInputEditor kruskal 分支（隐藏起点）；Share graph 白名单 + v1
- [x] 单测：金标准、平局确定性；属性：随机连通图总权重 = Prim（同一图）、树边数 = V−1；metamorphic：换起点无效（Kruskal 无起点）、全边反向不影响

### P13-5 DP 双序列：LCS + 编辑距离（分类 dp）
- [x] `DPInput` 扩展 `lcs`/`edit-distance`（两个字符串，小写字母 2–10）
- [x] Generator 复用 DPFrame：行/列表头 = 两串字符；逐格填 + dp-fill（choice: base/match/max/min + via: diag/up/left + dependencies）；末段回溯（dp-trace 逐步标注路径，LCS 拼出公共子序列、ED 还原编辑脚本）
- [x] DPFrame.trace 可选字段 + DPTable 路径高亮
- [x] DPInputEditor 扩展（两个字符串输入）；Share v2 `dpl`/`dpe`
- [x] 单测：金标准（"ABCBDAB"/"BDCABA" → LCS 4；"kitten"/"sitting" → 3）；属性：与递归参考实现一致、对称性 d(a,b)=d(b,a)；metamorphic：串反转 LCS 不变

### P13-6 学习系统接入
- [x] beginner.ts：全部新 semantic 分支（exhaustive switch 编译强制）+ BEGINNER_NOTES 补 6 新条目（顺带补 P12 遗漏的 topo-sort/prim 要点）
- [x] predict/engine.ts：hash-insert/probe、heap-compare/insert、uf-root/union、kruskal-accept/examine、dp-trace 出题策略（dp-fill 通用逻辑已覆盖新 choice）
- [x] Quiz：新增 ≥18 题（6 算法 × 3，概念/机制/推演）
- [x] path.ts：13 → 14 章（队列后插「哈希表」、树/堆章并入 heap-pq、图章后并入查集章、图章加 kruskal、DP 章加 lcs/edit-distance）
- [x] glossary.ts：≥8 新术语（哈希函数/哈希冲突/链地址法/路径压缩/按大小合并/优先队列/上滤/编辑距离）
- [x] Challenge 12 → 15：hash-ops（op 按钮）、heap-siftup（compare/swap）、uf-roots（pick 根）
- [x] complexity.ts 算法映射补新条目

### P13-7 契约与门禁
- [x] semanticCoverage：6 新条目 VARIANT_INPUTS + REQUIRED_TYPES；注册表结构断言更新（≥20 → 30 条目、8 → 10 分类、挑战 12 → 15）
- [x] property/metamorphic：share roundtrip 自动纳入新输入类型；predict/challenge 质量契约覆盖新挑战
- [x] 全量门禁：lint(0 warning) / typecheck / vitest / coverage ≥ 98/90/98/98 / build / playwright E2E（含 p13.spec.ts 新页面冒烟）
- [x] 文档：README（30 条目/10 分类/15 挑战/14 章）、CHANGELOG、SEMANTIC_STEP_SPEC 新类型、P13_FINAL_REPORT

## 风险与对策

- **改动面广（frame/semantic/share/编辑器/渲染器/学习系统）**：按 Phase 逐项落地，每 Phase 过门禁；新语义类型靠 exhaustive switch 编译器强制补全全部消费者。
- **覆盖率 98/90 门槛**：每算法带金标准 + 属性 + 分支测试；UI 渲染器走组件冒烟。
- **教学正确性**：Beginner 文案区分 Kruskal/Prim、LCS/ED 的转移语义；uf 的路径压缩单独成步而非静默修改。
