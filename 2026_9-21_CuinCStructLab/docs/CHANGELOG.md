# CHANGELOG.md

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 格式，版本遵循语义化。

## [1.2.0] — 2026-10-20（教材完整性扩充）

### Added
- **教材覆盖矩阵**（`docs/TEXTBOOK_COVERAGE.md`）：对照严蔚敏《数据结构（C 语言版）》与专插本知识库，逐章标注“完整覆盖 / 概念覆盖 / 刻意不覆盖”，并列出实现位置与验证方式。
- **核心算法补齐**：BF/KMP 与 next/nextval、哈夫曼树与编码/WPL、AVL 四种旋转、Prim/Kruskal/Dijkstra/Floyd/拓扑排序、拉链法与线性探测哈希表、LSD 基数排序（TS 处理负数移位；差分套件排除基数排序，因教学 C 版只保证非负）。
- **可视化实验室扩至 17 个**：新增 AVL、KMP、哈夫曼、拉链法哈希、线性探测哈希、有向图（拓扑/最短路）；无向图升级为带权，并加入 Prim/Kruskal/Dijkstra/Floyd。第 7/9/12 章的默认实验室分别修正为 KMP/AVL/哈希。
- **题库扩至 121 题**：新增 35 题，覆盖 KMP、哈夫曼、AVL、带权图、哈希与基数排序；每章仍保持 ≥6 题与 8 种题型全覆盖。
- **编程题扩至 20 道**：新增有序表归并、后缀表达式求值、KMP 定位、稀疏矩阵快速转置、二叉树高度、哈夫曼 WPL、图 BFS、Dijkstra、拉链法查找比较次数、基数排序；全部经真实 MSVC 编译运行全用例 Accepted。
- **教材扩展测试**（`tests/textbook-extensions.test.ts`）：覆盖 KMP next/nextval、哈夫曼编码/WPL、AVL 旋转、图算法、哈希、基数排序及实验室初始化。

### Fixed
- **中文版 MSVC 无法识别**：编译器版本签名原先只认英文 `Optimizing Compiler`，中文 banner 被判为“非编译器”；现按 `Microsoft (R) C/C++` + 版本号匹配，并新增中文本地化 banner 单测。
- **NFR-05 性能用例偶发超时**：并行 jsdom 负载下 64 元素排序步骤生成可能瞬时超过 200ms；保留阈值与多次取样，增加重试以吸收调度毛刺（代码回归时每次重试都会失败）。
- **稀疏矩阵转置用例期望顺序**：按转置矩阵行优先修正期望输出，并补充同列元素稳定性用例。

### Changed
- 排序差分套件改为 7 种比较排序；`SortId` 仍包含基数排序供动画与单测使用。
- CodingPage 空态文案与编程题列表同步 20 道题及覆盖范围。

## [1.0.1] — 2026-09-22（Release Hardening）

### Fixed
- **p-stack-push 错误 expected**：第 2 组用例期望由 `1 2 3 4 5 6 7 8` 修正为 `1 2 3 4 5 6 7`（栈满 push 忽略 + pop 弹出栈顶 8）；真 gcc 验证通过。
- **referenceSolution 不自包含**（CI 真 gcc 首跑发现）：6 题补类型定义与 include，p-mystrlen 补 `<stddef.h>`；runner 信号终止（SIGSEGV 等）由 null 退出码映射为非零，崩溃不再被误判 Accepted；判题 stdin EPIPE（子进程先退出）不再作为未处理错误。
- **章节完成状态降级**：done 章节复习时不再被重置为 learning（内存态与 SQL 均保持 done 单调终态）。
- **持久化 flush 竞态**：保存期间的新写入不再被旧 flush 清掉 dirty（revision 计数 + flush 串行链 + while-dirty 循环），压力测试 100 连写丢失场景修复。
- **「清空全部数据」**：Web/Electron 统一 `resetDatabase()`——先关闭连接再删除底层介质（IndexedDB 库 / userData 文件），UI 状态同步清空；此前 Electron 下完全无效、Web 下连接未关可能阻塞。
- **知识掌握度系统**：统计基于知识点注册表全集（未做题的知识点也参与）；章节关联不再依赖 `chapter.title === knowledgePoint`；错题手动掌握按 exerciseId 精确关联。
- **教学复杂度描述**：单链表不再孤立宣称"插入删除 O(1)"（明确接线 O(1)/定位 O(n)）；树章节补平衡/平均与最坏退化说明。
- **getDb 并发双开**：并发调用复用同一 open promise；open 代次 token 防 reset 期间旧实例"复活"；关闭前 flush 防抖窗口内的修改。

### Security
- Electron 加固：`webSecurity`/`sandbox`/`contextIsolation` 全开启；生产构建经 `app://` 标准协议加载（替代 `file://` + 关同源限制）；CSP（响应头 + 构建产物 meta）；`setWindowOpenHandler` 全拒 + `will-navigate` 白名单；`app://` 路径穿越防护。
- IPC 参数验证（渲染层不可信）：`db:save` 仅接受 Uint8Array ≤64MB；`runner:compileAndRun` 全字段验证（kind 白名单/长度上限/cases ≤100/timeLimitMs ∈ [100,30000]）。
- preload 最小暴露（7 个函数）；SECURITY.md 更新加固清单。

### Changed
- **Runner 统一**：全部编译/运行逻辑唯一收敛到 `electron/runner-core.cjs`（消除 TS/CJS 双实现漂移：MSVC `/Fe:` 参数、探测回退、输出限幅）；`durationMs` 从恒 0 改为 `performance.now()` 真实计时。
- **自定义编译器链路**：设置页浏览（chooseCompilerPath）→ 检测并保存 → 显示类型/路径/版本 → 持久化（重启恢复）→ CodingPage 使用；失效自动回退 PATH 探测并提示。
- **退出落盘**：beforeunload/visibilitychange 强制 flush；防抖窗口内关闭页面不再丢数据。

### Added
- **真实 gcc 集成测试**（CI Ubuntu 强制执行）：全部 10 题 referenceSolution 编译运行全用例 Accepted；覆盖 WA/CE/RE/TLE、无限循环终止、输出洪泛限幅、stdin、Unicode、临时目录清理。
- **数据导入**：schema/版本校验（损坏 JSON/未来版本/非法字段拒绝）→ 预览 → 自动备份 → 事务导入（失败回滚零破坏）。
- **知识点注册表**（KnowledgePointRegistry）：id/name/chapters/tags/relatedExerciseIds/relatedLabId。
- **CI workflow**：Node 20/22 矩阵（lint/typecheck/test/coverage/build/smoke）+ ubuntu gcc-runner job + windows package job（electron-builder Artifact）。
- **coverage 门禁真正执行**：thresholds 85/80/85/85 未达标即失败。
- **Windows 打包**：electron-builder（NSIS 安装包 + Portable，x64），打包产物实际启动 Smoke 通过。
- **可访问性**：统一 `:focus-visible` 键盘焦点环；响应式断点（≤1024px/≤900px）不裁切关键内容。
- **教学准确性守卫测试**（7 例静态断言防回归）。
- MIT LICENSE 文件（与 README 声明一致）。

## [1.1.0] — 2026-09-22（Semantic Correctness & Runner Reliability）

### Added
- **差分测试框架**（`src/differential/` + `tests/differential/`）：教学 C 代码（真实编译）↔ TS Core 的**语义级一致性验证**。覆盖顺序表/单链表/双向链表/顺序栈/循环队列/BST/Heap（max+min 对偶）/Graph DFS+BFS/7 种排序/二分查找；每结构 ≥100 轮固定 seed（mulberry32）随机操作序列，排序每算法 ≥100 组输入（空/单/已序/逆序/全重复/负数/随机/大重复率）。C 侧 = 各模块教学 C 代码本身（Harness 自动生成、STATE 行协议机器可解析、批量单编译）；语义归一化只比值序列/观察序列，不比地址/节点 id。
- **Compiler Adapter 架构**（`electron/compiler-adapters.cjs`）：Gcc/Clang/Msvc 统一接口（versionArgs/parseVersion/buildCompileArgs/probe/supports/getEnvironmentInfo/classifyExit）；探测函数可注入（mock 测试）。MSVC 参数新增 `/std:c11`（教学代码用 C99 语法）。
- **跨平台 CI**：clang job（差分 + 判题 + **GCC↔Clang 判题一致性**含 AC/WA/CE/RE）、MSVC job（ilammy/msvc-dev-cmd 真实 cl：全部 10 题 + 差分）、Electron E2E job（xvfb + gcc）；package 依赖全部关键 job（编译器测试失败不再产出 Release 包）。
- **Playwright Electron E2E**（`tests/e2e/`，6 场景真用户流程）：启动/课程进度跨重启持久化/实验室单链表回放（Next/Previous/Jump 终态 10 15 20 30）/判题 Accepted/判题 Wrong Answer/导出→清空→导入恢复；`--user-data-dir` 隔离。
- **Snapshot Engine 审计**（`docs/SNAPSHOT_ENGINE_AUDIT.md`）：n=16..256 实测（selection n=256 单操作 653MB 序列化/873MB heap，整体 JSON.stringify 超 V8 字符串上限）；教学规模（UI 上限 40）<1s/<100MB，**保持 v1 不重构**，v2 触发条件写入 Known Limitations。
- P15 设计文档：`P15_SEMANTIC_CORRECTNESS.md` / `COMPILER_ADAPTER_SPEC.md` / `DIFFERENTIAL_TEST_SPEC.md`。

### Fixed
- **spawn error 可被误判 Accepted**（实证：expected 为空 + 启动失败 → accepted）：judge 现按 ProcessOutcome 分类，`spawn_error`/`signal`/非零退出码一律 Runtime Error，绝不进入输出比对。
- **输出限幅单 chunk 超限**：`if (len < MAX) += chunk` 改为字节级累加器（Buffer slice + 固定截断提示），最终输出恒 ≤ `MAX_OUTPUT + 提示长度`（8MB 单块/双向洪泛测试覆盖）。
- **POSIX 进程树泄漏**：子进程以独立进程组启动（detached），超时 `kill(-pgid, SIGKILL)` 整组终止（孙进程心跳测试验证；Windows 沿用 taskkill /T /F）。
- **cleanup 全分支化**：临时目录清理移入 finally（编译失败/运行失败/超时/信号/异常 throw 均覆盖）。
- **`app://` 路径穿越**：`startsWith(DIST_ROOT)` 前缀判断（兄弟目录 `dist-evil` 可穿越，已证伪）→ `path.relative` 判定 + 拒绝 `..`/绝对路径/NUL/非法编码；纯函数抽出可单测（13 用例含 `%2e%2e`/混合大小写/嵌套穿越）。
- **customPath 探测缺陷**：不再对所有编译器统一 `--version`（cl 不支持）；版本结论由**签名匹配**决定（任意 exe 无法冒充，路径名只影响尝试顺序）；MSVC banner 从 stderr 解析；cl 存在但 INCLUDE/LIB 未初始化 → 明确"MSVC 开发环境未初始化"提示，不再误判可用。
- README Node 版本与实际依赖对齐（`>=22.22`，jsdom 30 的最低要求； engines 声明同步）。

### Changed
- **ProcessOutcome 平台无关抽象**：execSafe 返回 `{exitCode, signal, timedOut, spawnError, durationMs}`；信号语义 POSIX 报 signal、Windows 映射非零退出码（0xC0000005），judge 消费 `classifyOutcome`。
- **二分查找重复值规范裁决**（any-match：返回某个匹配下标）：JUDGE_SPEC/DATA_STRUCTURE_SPEC/第 12 章教学内容同步。

## [Unreleased]

### Added
- 完成全部开发文档（PRODUCT / REQUIREMENTS / ARCHITECTURE / DATA_STRUCTURE_SPEC / VISUALIZATION_SPEC / C_CODE_SPEC / EXERCISE_SPEC / JUDGE_SPEC / DATA_SPEC / UI_UX_SPEC / TEST_PLAN / ROADMAP / CHANGELOG）。
- Architecture Review：确认技术选型（Web 内核 + 可选 Electron 外壳、sql.js、快照回退、CodeMirror），修正了循环队列判满约定、BST 删除采用中序前驱等决策并回写文档。
- P0：Vite + React + TS strict 脚手架、ESLint 边界规则（core 禁 UI 依赖）、Vitest 流水线（verify = lint+typecheck+test+build）、GitHub 仓库创建。
- P1：核心类型系统（Step / VisualState / MemorySnapshot）、StepRecorder（structuredClone 快照 + deepFreeze 防御性不可变）、SimMem 模拟内存面板；顺序表（含扩容三步搬移）、单链表（插入两步接线/删除绕过/销毁先存 next）、双向链表（四步插入/两步绕过）、顺序栈/链栈/括号匹配、循环队列（wrap-around）/链队列（空队特判）/假溢出演示、二叉树四种遍历（CallStack 同步）、BST（删除三情形 + 中序前驱）、堆（上滤/下滤/Floyd 建堆）、图（邻接矩阵/表、增删点边、DFS 递归栈/BFS 队列）；全部配教学 C 代码与 codeLine 映射。

- P2：usePlayback 播放控制器（快照回退/5 档速度/键盘快捷键/末尾自动暂停）、CodePanel（行高亮+行级解释+新手模式说明条）、Variables/Memory/CallStack 面板、PlaybackBar、VisualizationShell 组合容器。

- P3：7 种排序（纯函数版 + 步骤版 + 计数器 + 复杂度/稳定性元数据 + 各自教学 C 代码）、顺序/二分查找（含无序告警）、compareSorts 多算法比较数据基础。

- P4：课程内容数据模型（14 段教学结构 + vizOp 锚点）、全部 14 章内容（Ch0 预备知识 ~ Ch13 排序，含 30+ 段教学 C 代码与行级 notes）、App 布局（侧栏导航/新手模式开关/主题切换）、课程列表页 + 章节页三栏布局（左目录/中正文/右代码面板）、AppStore 全局状态、内容完整性测试。

- P5：ArrayView（index/value/写操作突出/容量标尺）、BarsView、ListView（节点双格/指针 chips/floating 行）、StackView、QueueView（环形格子+front/rear 游标）、StateRenderer 分发；Labs 注册表（7 个线性实验室，含 Ch0 指针内存演示、假溢出演示、括号匹配）；LabPage（结构选择/数据初始化/操作参数/动画执行）；行号审计测试与三者同步性集成测试。
- 行号系统重构：全部数据结构模块改用 buildLineMap（按 C 代码文本运行时定位行号），修复多处硬编码行号偏移导致的"动画与代码不同步"。

- P6：TreeView（中序 x/深度 y 布局、遍历序号、freed 虚化、层序队列面板）、HeapView（树+数组双视图）、GraphView（SVG 拖动节点、visited/current/next 三态、frontier 面板、有向箭头）；4 个进阶实验室（树遍历含调用栈、BST 删除三情形、堆三操作、图 DFS/BFS/增删）。
- P7：SortingLab（单算法动画 + 查找模式）、Compare Mode（≤3 算法并排、共享步进、到尾停留显示最终计数）、排序/查找实验室集成测试。

- P8：8 题型判分引擎（多选集合相等/填空白白宽容/补全全对才得分）、题库 86 题（14 章每章 ≥6 题，覆盖全部题型）、题库页（章节/题型筛选 + 答题 + 解析 + 重做）、AppStore 答题记录与错题本内存实现、题库完整性与判分矩阵测试。

- P9：sql.js（asm.js 版，零 wasm 配置）AppDatabase（防抖持久化/事务/JSON 导出/损坏报错不覆盖）、IndexedDb/Memory 双后端、schema v1 migration（幂等）、全部仓库（进度/答题/错题/笔记/收藏/设置/日活/提交）、掌握度规则与连续天数、AppStore 双写 SQLite + 启动恢复 + 存储错误横幅；持久化集成测试（模拟重启数据不丢）。

- P10：错题本页（错因筛选/重练/标记掌握）、学习统计页（完成度/正确率/连续天数/章节进度条/掌握分布/近 30 天趋势柱图）、全局搜索页（章节/算法/题目，搜"指针"命中预期）、页面冒烟测试（9 个路由 + 答题交互）。

- P11：判题比对规范化（CRLF/LF、行尾空白、末尾换行；中间空行/大小写/行内空格严格）、判题状态机（AC/WA/CE/RE/TLE，WA 展示 输入/Expected/Actual/差异行）、本地 Runner（编译器探测 gcc/clang/cl + Windows 常见路径、spawn 数组 argv 防注入、独立临时目录、超时 + taskkill /T /F 进程树终止、1MB 输出限制、用后清理）、10 道编程题（题面/模板/用例/参考答案/判题 harness）、CodeMirror 编辑器 CodingPage（无编译器降级提示）、SECURITY.md。

- P12：设置页（主题/新手模式/编译器探测与自定义路径/JSON 导出/清空数据二次确认）、章节页收藏与学习笔记（本地保存）、Electron 桌面外壳（主进程文件持久化桥 + Runner IPC 桥 + preload 最小暴露，contextIsolation）、Electron 冒烟测试通过（electron:smoke 加载生产构建返回 0）、渲染层双后端自动切换（桌面 IndexedDB ↔ Electron 文件）。

- P13（最终审计）：15 项审计清单专项测试（链表断链/空指针/循环队列 front-rear/BST 删除后中序严格递增/堆随机操作性质保持/有环图不重复访问/排序边界/二分命中/性能指标/动画代码同步）；性能优化（structuredClone → fastClone）；README.md 与 FINAL_REPORT.md；v1.0 标签。

### Fixed
- bstInsert 缓存旧快照节点引用导致父指针未接上（断链）——改为 mutate 内按 id 重新定位。
- deletePure 情形三"前驱即左孩子"分支挂接错误。
- graphFrom 无向图只存单向边导致邻接矩阵不对称、DFS 邻居缺失。
- StepRecorder.finish 递归冻结全部步骤（快照防篡改）。
