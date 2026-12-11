[中文](#中文) | [English](#english)

# 学习工作台 · Study Tools

## 中文

一个以本地学习数据为中心的 Windows 桌面工作台，将编程练习、算法与数据结构可视化、数学实验、英语阅读、政治理论、学习管理和小游戏整合到同一个窗口。AI 学习助手为可选功能，使用远程模型时需要网络与相应服务权限。

此仓库提供经过筛选的公开源码：桌宠、壁纸与开屏使用原创几何图形；英语选文、译文、词表与教材配套题使用小型原创示例。私人学习库、完整教材、原角色视频、路演工程和私人发行包不随仓库提供。11 个模块的代码入口保留，默认内容与私人版本不同。根统一许可证仍待维护者选择，公开可见不等于整仓已获开源许可，详见下方许可说明。

### 功能

当前 [模块清单](modules.json) 注册了 11 个模块：

| 模块 | 主要能力 |
| --- | --- |
| 算法动画 | 排序、查找、树与图等算法的播放、单步、比较；学习路线、预测、小测、挑战与进度 |
| C 执行可视化 | 编辑单文件 C 程序，以 GCC/GDB 真实执行并查看源码行、变量、指针、内存与调用栈 |
| 编程练习 | C/C++/Python 多文件编辑、诊断补全、本地编译运行、自动判题、题库、复习与备份 |
| C 数据结构 | 章节课程、链表/栈/队列/树/图等交互实验、排序比较、题库与 C 编程判题 |
| 数学实验室 | 章节引导、公式输入、二维函数与参数曲线、微积分和平面几何实验、预设三维曲面与向量 |
| 学习计划 | 今日待办、日期计划、四象限、目标拆解、周期任务、图片备注与备份恢复 |
| 随心记 | Markdown 编辑与预览、公式和代码块、图片、学科标签、模块关联、导入导出与复习任务 |
| 英语阅读 | 文章与摘录、离线词典、词句本、间隔复习；可选模型释义、分段翻译与检查建议 |
| 政治理论 | 毛概与习概的章节学习、来源对照、闭卷回忆、客观题、材料训练与到期复习 |
| 学习资料库 | 阅读自行导入的 C 语言与数据结构 PDF 资料，按学科、正文、代码或专题检索并续读 |
| 小游戏大厅 | 英语「词境漫游」、C 语言「浮岛远征」和数据结构「重启数据城」 |

工作台提供模块切换、功能搜索、深浅主题、透明度、界面缩放、独立文字尺寸和可关闭的开屏动画。切换模块保留已打开页面的会话状态；重启后恢复范围以各模块实际保存机制为准。

**cuin 助手**支持多供应商、多模型、流式对话、图片问答、工作台截图预览、多会话、性格与长期记忆。窗口内的桌宠可拖动、点击聊天和显示本地台词；模型碎碎念与截图需在设置中按需选择。

### 界面示例

以下为仓库已有的独立模块界面，与最新桌面工作台可能有差异。

| 数学实验室 | C 执行可视化 |
| --- | --- |
| ![数学独立模块：公式输入与二维绘图](2026_9-11_Math-Visualizer/mathviz-codex-docs/docs/screenshots/lab-input.png) | ![C 独立模块：代码与执行状态](2026_9-21_C-Visualizer/docs/assets/overview.png) |

### 环境要求

- **系统**：当前桌面目标为 Windows 10/11 x64；不承诺 macOS 或 Linux 的完整工作台兼容性。
- **源码环境**：建议 Node.js **24.19.0**，与数学模块的 [.nvmrc](2026_9-11_Math-Visualizer/mathviz-codex-docs/.nvmrc) 一致；根 [package.json](package.json) 声明 `>=22.22`，但部分锁定依赖要求更高补丁版本，请优先采用推荐版本。数学依赖使用 **pnpm 12.3.4**，其余模块使用 npm。
- **安装依赖**：需要访问 npm/Electron 等依赖下载源；普通学习功能不需要账号或 AI Key。
- **编程运行**：源码版需自行准备对应工具链。编程练习支持 GCC/G++、Clang/Clang++、MSVC 和 Python；C 执行可视化需要 GCC 及启用 Python 支持的 GDB。C 数据结构判题需要可用的 C 编译器。
- **原生构建**：`npm run build:native` 需要 Visual Studio / Build Tools 的 MSVC x64 C++ 工具与 Windows SDK；原生依赖没有匹配预编译文件而需源码构建时，还需 Python 和 C++ 构建环境。
- **图形与导入工具**：三维数学需要可用的 WebGL。仅在转换 PDF 资料时需要 Python 3.12+、PyMuPDF 与 Pillow；阅读已经导入的资料不需要这些转换工具。

本地编译运行会执行真实程序。资源限制和进程清理不构成可运行恶意代码的安全沙箱；只运行可信代码。C 调试的单文件、预填标准输入和采样限制见 [真实 C 执行说明](2026_9-21_C-Visualizer/docs/NATIVE_RUNTIME.md)。

### 安装

取得源码后，在项目根目录运行：

```powershell
node --version
pnpm --version
npm run setup
npm start
```

`setup` 按现有锁文件安装六个非静态入口模块的依赖：数学使用 `pnpm install --frozen-lockfile`，其余使用 `npm ci`。根目录没有依赖清单项，单独执行根目录的 `npm install` 不能完成工作台安装；Electron 来自编程练习模块。

首次启动可能仍需下载 Electron，并会构建所需模块，请保持网络可用。后续启动根据源码指纹和产物状态复用有效构建，只重建有变化或缺失的模块。`npm run dev` 使用同样的增量启动流程；需要模块热更新时，使用对应子项目自己的开发命令。Windows 下也可双击 `启动学习工作台.cmd`。

若已经取得单独构建的 Windows 便携目录，可运行其中的 `StudyTools.exe`，无需安装 Node.js。保留整个目录；默认打包不附带编译器，只有明确启用工具链的包才包含相应编译/调试工具。此处不提供公共下载地址，工作区中的私人发行包与路演资料不作为公开分发物。

### 配置与数据

**基础设置**：点击顶部齿轮或按 `Ctrl+,`，配置主题、透明度、缩放、文字尺寸、置顶、启动页面和开屏动画。配置会保存在本机；「学习数据」可打开当前数据目录。编译器或解释器未被自动发现时，在编程练习设置中手动指定路径。

**AI 连接**：在助手设置中添加供应商地址、模型 ID 和所需的 API Key，按模型实际能力启用图片和推理选项。支持 OpenAI Chat Completions 兼容服务；远程地址使用 HTTPS，本地服务可使用 HTTP，需先自行启动并按接口要求关闭 Key 要求。远程模型需要网络、有效权限，费用由服务商决定。

**本地教材**：基础启动无需 `.env`。政治教材优先从数据目录的 `politics/textbooks/` 读取；仅源码开发时可选设环境变量 `STUDY_TOOLS_TEXTBOOKS_DIR`，作为本地缺失文件的显式回退目录。便携版仅使用数据目录；普通源码与打包流程不包含完整教材。

学习记录默认本地保存。发送聊天时，所选历史、启用的性格与记忆，以及主动附加的图片/页面上下文会交给当前供应商；英语 AI 功能也会发送相应词句或段落。启用**模型碎碎念**后会自动使用当前学习页面文字，并可按设置附带截图；选择本地台词或关闭此功能可避免此类模型请求。「看工作台」会先预览，确认发送才上传。

密钥由本机加密保存，换电脑、用户或数据位置后可能需要重新填写。`assistant/SOUL.md` 和 `assistant/MEMORY.md` 分别保存性格与长期记忆；对话保存在 `assistant/conversations/`。聊天附图只在内存保留，重启后需重新添加。

默认数据位置：源码版为项目根的 `.study-tools-data/`；便携版为 `StudyTools.exe` 同目录的 `.study-tools-data/`。

| 子目录 | 内容 |
| --- | --- |
| `browser/` | 按模块来源隔离的 localStorage、IndexedDB 等浏览器数据；包括学习计划主库 |
| `codebench/`、`structures/` | 编程练习和数据结构的数据库及相关状态 |
| `notes/`、`english/`、`politics/` | 笔记与附件、英语和政治学习记录 |
| `planner/backup/` | 学习计划的自动快照与备份 |
| `assistant/` | 模型配置、会话、性格和长期记忆 |
| `c-library/`、`politics/textbooks/` | 自行导入的阅读资料、目录及关联图片 |
| `exports/` | 导出文件 |

迁移前正常退出工作台，再备份完整数据目录，保留图片和资料的相对结构。旧独立应用的数据不会自动合并；先在旧应用导出，再通过对应模块的预览/确认导入。学习计划导入会替换当前清单，操作前先备份。数据、导出、凭据和测试截图可能含个人内容，不应随源码公开。

### 使用

1. 在总览中选择模块，或搜索要使用的功能；`Alt+1`～`Alt+9` 切换前九个模块，`Alt+0` 回总览，`Alt+←/→` 在当前模块内后退/前进。
2. 算法和数据结构从课程或实验室开始；编程练习先确认工具链，再运行或判题；C 可视化的标准输入在运行前填好。
3. 阅读时将词句或考点存为随心记，确认后创建学习计划中的复习任务；细粒度复习仍由各模块自己的队列管理。
4. 点击顶部 cuin 或窗口内桌宠打开助手。需要图片或页面问答时，检查预览内容与当前模型能力后再发送。

学习资料库需要用户自行导入有权使用的 PDF。转换命令示例：

```powershell
python -I scripts/import-c-library.py ".\my-pdfs" --out artifacts/study-library-import/c
```

这会生成页图和目录，不修改原 PDF；示例指定了工作区内的独立输出，不会直接写入日常资料库。接入格式和输出位置见 [PDF 导入脚本](scripts/import-c-library.py)；运行 `python -I scripts/import-c-library.py --help` 查看参数。政治内容为自写学习概述与原创练习，模块中保留来源链接和历史核对记录；概述不作为文献或教材原文，也不作为官方试题或教师审定教材。

### 目录结构

```text
Study_Tools/
├─ package.json / modules.json        统一命令与模块注册
├─ 启动学习工作台.cmd                 Windows 源码启动入口
├─ desktop/                          Electron 宿主、IPC、存储与公共界面
├─ scripts/                          依赖安装、构建、验证、导入与打包
├─ tests/                            工作台整合层测试
├─ 2026_9-21_AlgoPlayground/          算法动画
├─ 2026_9-21_C-Visualizer/            C 执行可视化
├─ 2026_9-21_CuinCodeBench/           编程练习与桌面后端
├─ 2026_9-21_CuinCStructLab/          数据结构课程、实验与判题
├─ 2026_9-11_Math-Visualizer/         数学；接入入口为 mathviz-codex-docs/
├─ 2026_8-3_TODOList/                学习计划
├─ 2026_10-24_QuickNotes/            随心记
├─ 2026_10-24_FlashEnglish/          英语阅读
├─ 2026_10_25_Politics/              政治理论
├─ c-library/ / mini-games/          学习资料库与小游戏
└─ docs/                            模块接入说明与历史记录
```

### 核心架构

Electron 主进程根据 `modules.json` 创建独立 `WebContentsView`，通过本地 `study://` 协议加载各模块。React/Vite、Next.js 和原生静态页面分别构建和运行，保留各自的路由与计算引擎；preload 白名单与主进程 IPC 提供受控的文件、存储、编译执行及跨模块操作。

算法与数据结构以步骤/快照驱动播放器；工作台的 C 可视化通过 GCC/GDB 采集真实执行轨迹，独立浏览器版仍使用教学解释器。编程练习复用自身 Electron 后端与 SQLite，数学通过 `STUDY_TOOLS_BUILD=1` 导出静态页面，无需另开 Next.js 服务。学习计划只复制网页资源，随心记、英语、政治、资料库与小游戏直接加载静态资源。

更多内部说明见各模块 README：[算法](2026_9-21_AlgoPlayground/README.md)、[C 可视化](2026_9-21_C-Visualizer/README.md)、[编程练习](2026_9-21_CuinCodeBench/README.md)、[数据结构](2026_9-21_CuinCStructLab/README.md)、[数学](2026_9-11_Math-Visualizer/mathviz-codex-docs/README.md)。子模块文档中的独立启动和发布说明不等同于整个工作台的发布状态。

### 构建与测试

以下命令在根目录执行，均以已经安装依赖为前提：

```powershell
npm run build                 # 构建全部需要编译的模块
npm run build:math            # 仅数学
npm run build:planner         # 仅学习计划
npm start -- --build          # 强制全量构建后启动
npm run build:native          # Windows 原生资源限制执行器；需要 MSVC
npm test                      # 根 tests/ 测试与工具链检查
npm run verify                # 根测试 + 模块检查矩阵，可能耗时较长
npm run test:e2e              # Electron 整合流程
```

定向桌面检查包括 `npm run test:math`、`test:planner`、`test:notes`、`test:english`、`test:politics`、`test:mini-games`、`test:settings` 和 `test:c-native-ui`。根测试缺少所需工具链时会记录「未验证」并返回非零退出码；不要把跳过项当成通过。`verify` 按模块能力执行 lint、类型检查和测试，静态模块不适用的检查会明确标记。运行证据写入 `artifacts/`；本文列出入口，不宣称这些检查已在读者环境中通过。

生成独立 Windows 候选目录并验证：

```powershell
node scripts/package.mjs --output=release/StudyTools-candidate
node scripts/e2e.mjs --packaged --portable-dir=release/StudyTools-candidate
```

输出目录应选用全新名称。打包默认先重新构建，再收集 Electron、模块资源和运行依赖；学习数据不默认打入普通包。若需随包工具链，先构建原生执行器，再使用 `--with-toolchains` 与全新的 `--output=release/<名称>`；工具链准备需要下载，并需保留其许可。发布前另行检查资料、角色与媒体的再分发权限。

### 许可证与第三方

**根目录目前没有 `LICENSE`，整个工作台的统一授权状态尚未选定，需由维护者确认。** 以下五个子模块已经保留各自的 MIT 许可证，仅适用于各自许可范围：[AlgoPlayground](2026_9-21_AlgoPlayground/LICENSE)、[C-Visualizer](2026_9-21_C-Visualizer/LICENSE)、[CuinCodeBench](2026_9-21_CuinCodeBench/LICENSE)、[CuinCStructLab](2026_9-21_CuinCStructLab/LICENSE)、[MathViz](2026_9-11_Math-Visualizer/mathviz-codex-docs/LICENSE)。

第三方代码、字体和工具链遵循各自条款，见 [第三方说明](THIRD_PARTY_NOTICES.md)。其中 YunYueSama 的 [codex-deepseek-pet](https://github.com/YunYueSama/codex-deepseek-pet) 使用自定义署名许可，需保留作者、仓库地址与 [完整许可](desktop/ui/vendor/codex-deepseek-pet.LICENSE.txt)，不可当作 MIT。公开版已用原创几何素材和小型原创学习示例替代未核实分发权的角色、壁纸、视频、词表释义、名句译文与教材配套题；完整教材及个人学习资料需自行合法导入。历史视频制作工程不在此源码快照中。

### 贡献

欢迎提供可复现的问题或范围明确的改动。说明涉及的模块、系统与 Node 版本、复现步骤和预期行为，先移除日志或截图中的个人内容。修改时保留模块边界，更新相关检查与说明；验证时使用独立数据目录，勿以真实学习库作测试夹具。提交前运行相应模块检查和 `git diff --check`，保留原有许可证与第三方署名。

## English

A Windows desktop workbench centered on local learning data. It brings programming practice, algorithm and data structure visualization, mathematics, English reading, political theory, planning, notes, and learning games into one window. The AI assistant is optional; remote models require network access and permission to use the selected service.

This repository contains a filtered public source snapshot. The companion, wallpapers, and boot screen use original geometric artwork; English readings, translations, vocabulary, and textbook companion exercises use small original examples. Private learning data, complete textbooks, the original character videos, presentation projects, and private packages are excluded. All 11 module entry points are retained, with different default content from the private version. A root license is still awaiting the maintainer's choice: public visibility does not grant an open-source license for the entire repository. See the license section below.

### Features

The current [module manifest](modules.json) registers 11 modules:

| Module | Main capabilities |
| --- | --- |
| Algorithm animations | Playback, stepping, and comparison for sorting, searching, trees, and graphs; learning paths, predictions, quizzes, challenges, and progress |
| C execution visualizer | Edit a single C file and inspect source lines, variables, pointers, memory, and call stacks from real GCC/GDB execution |
| Programming practice | C/C++/Python editing with multiple files, diagnostics and completion, local compilation, judging, problem banks, review, and backups |
| C data structures | Chapter courses, interactive lists/stacks/queues/trees/graphs, sorting comparisons, question banks, and C programming exercises |
| Math lab | Guided lessons, formula input, 2D functions and parametric curves, calculus and plane geometry experiments, preset 3D surfaces and vectors |
| Study planner | Daily tasks, date planning, priority matrix, goals, recurring tasks, image notes, and backup/restore |
| Quick notes | Markdown editing and preview, formulas and code blocks, images, subject tags, module links, import/export, and review tasks |
| English reading | Articles and excerpts, an offline dictionary, vocabulary, and spaced review; optional model definitions, paragraph translation, and checking |
| Political theory | Courses on Mao Zedong Thought and Xi Jinping Thought, source references, closed-book recall, questions, material-based exercises, and scheduled review |
| Study library | Read your own imported C and data structure PDFs, search by subject/text/code/topic, and resume reading |
| Learning games | English “Wordwild,” C “Floating Island Expedition,” and data structures “Restart Data City” |

The host provides module switching, feature search, light/dark themes, transparency, interface zoom, separate text sizing, and an optional boot animation. Switching modules keeps open pages in memory; recovery after restart depends on each module's persistence rules.

The **cuin assistant** offers multiple providers and models, streamed replies, image questions, workbench screenshot previews, conversation history, personality settings, and long-term memory. Its in-window companion supports dragging, opening chat, and local dialogue; model-generated remarks and screenshots can be selected in settings.

### Screenshots

These existing screenshots show standalone modules and may differ from the current desktop workbench.

| Math lab | C execution visualizer |
| --- | --- |
| ![Standalone math module: formula input and 2D plotting](2026_9-11_Math-Visualizer/mathviz-codex-docs/docs/screenshots/lab-input.png) | ![Standalone C module: code and execution state](2026_9-21_C-Visualizer/docs/assets/overview.png) |

### Requirements

- **System**: Windows 10/11 x64 is the current desktop target. Full workbench compatibility with macOS or Linux is not guaranteed.
- **Source environment**: Node.js **24.19.0** is recommended, matching the math module's [.nvmrc](2026_9-11_Math-Visualizer/mathviz-codex-docs/.nvmrc). The root [package.json](package.json) declares `>=22.22`, but some locked dependencies require later patch versions; prefer the recommended version. Math dependencies use **pnpm 12.3.4**; the other modules use npm.
- **Dependency installation**: access to npm/Electron download sources is required. Ordinary learning features need no account or AI key.
- **Program execution**: source users supply their own toolchains. Programming practice supports GCC/G++, Clang/Clang++, MSVC, and Python. The C execution visualizer requires GCC and a GDB build with Python support; data structure judging requires a working C compiler.
- **Native builds**: `npm run build:native` requires Visual Studio / Build Tools with MSVC x64 C++ tools and the Windows SDK. Building native dependencies from source when no matching prebuilt binary is available also requires Python and C++ build tools.
- **Graphics and import tools**: 3D math needs working WebGL. Python 3.12+, PyMuPDF, and Pillow are needed only to convert PDFs; reading previously imported documents does not require those conversion tools.

Local compilation executes real programs. Resource limits and process cleanup do not provide a sandbox for malicious code; run trusted code only. See the [native C runtime notes](2026_9-21_C-Visualizer/docs/NATIVE_RUNTIME.md) for single-file, predefined input, and trace-sampling limits.

### Installation

After obtaining the source, run these commands from the project root:

```powershell
node --version
pnpm --version
npm run setup
npm start
```

`setup` installs the six modules with non-static entry points using their existing lockfiles: `pnpm install --frozen-lockfile` for math and `npm ci` for the others. The root package has no dependencies, so running `npm install` only at the root does not install the workbench. Electron is resolved from the programming practice module.

The first launch may still download Electron and builds the required modules, so keep network access available. Later launches reuse valid outputs based on source fingerprints and output state, rebuilding changed or missing modules. `npm run dev` uses this same incremental launch flow; use each subproject's own development command for hot reload. On Windows, `启动学习工作台.cmd` launches the source version as well.

If you already have a separately built Windows portable directory, run its `StudyTools.exe` without installing Node.js. Keep the entire directory. Default packages do not bundle compilers; only packages explicitly built with toolchains include them. No public download URL is provided here. Private release packages and presentation materials in the workspace are not public distributions.

### Configuration and data

**General settings**: use the top gear button or `Ctrl+,` to configure theme, transparency, zoom, text size, always-on-top behavior, startup page, and boot animation. Settings are stored locally; the learning-data option opens the active data directory. If toolchain detection fails, set compiler or interpreter paths in programming practice settings.

**AI connections**: add the provider endpoint, model ID, and required API key in assistant settings. Enable image and reasoning options according to the model's actual capabilities. OpenAI Chat Completions-compatible services are supported. Remote endpoints use HTTPS; local services may use HTTP. Start local services yourself and disable the key requirement if appropriate for that endpoint. Remote services require network access and valid permissions; the provider determines charges.

**Local textbooks**: basic startup needs no `.env`. Political theory textbooks are read from `politics/textbooks/` under the data directory first. Source development may optionally set `STUDY_TOOLS_TEXTBOOKS_DIR` as an explicit fallback for files missing locally. Portable builds use only the data directory. Ordinary source and packaging workflows do not include complete textbooks.

Learning records stay local by default. Chat requests send the selected history, enabled personality and memory, and any attached images/page context to the chosen provider. English AI features send the relevant words or paragraphs. Enabling **model-generated companion remarks** automatically uses text from the current learning page and may include screenshots according to settings; choose local dialogue or disable the feature to avoid these model requests. “Look at workbench” shows a preview before upload on send.

Keys are encrypted locally and may need re-entry after changing computers, users, or data locations. `assistant/SOUL.md` and `assistant/MEMORY.md` hold personality and long-term memory; conversations live in `assistant/conversations/`. Chat image attachments remain in memory and must be attached again after restart.

Default data locations: `.study-tools-data/` under the source project root, or beside `StudyTools.exe` in a portable directory.

| Subdirectory | Contents |
| --- | --- |
| `browser/` | localStorage, IndexedDB, and other browser data isolated by module origin, including the planner's primary database |
| `codebench/`, `structures/` | Programming practice and data structure databases and related state |
| `notes/`, `english/`, `politics/` | Notes and attachments, English records, and political theory records |
| `planner/backup/` | Planner snapshots and backups |
| `assistant/` | Model settings, conversations, personality, and long-term memory |
| `c-library/`, `politics/textbooks/` | Your imported documents, catalogs, and related images |
| `exports/` | Exported files |

Exit normally before migration, then back up the complete data directory while preserving relative image and document paths. Standalone applications' data is not merged automatically: export from the old application and use the corresponding module's preview/confirmation import. Planner imports replace the current list, so back it up first. Data directories, exports, credentials, and test screenshots may contain personal content and should not be published with source code.

### Usage

1. Select a module from the overview or search for a feature. `Alt+1`–`Alt+9` select the first nine modules; `Alt+0` returns to the overview; `Alt+Left/Right` navigates within the current module.
2. Start algorithms and data structures from a course or lab. Verify toolchains before running or judging programs. Enter C visualizer input before execution.
3. Save vocabulary or study points as notes and confirm review tasks for the planner. Each module still manages its own detailed review queue.
4. Open the assistant using cuin in the top bar or the in-window companion. Check attached content and model capabilities before sending image or page questions.

The study library requires PDFs you have the right to use. Example conversion:

```powershell
python -I scripts/import-c-library.py ".\my-pdfs" --out artifacts/study-library-import/c
```

The command generates page images and a catalog without changing the PDFs. The example uses a separate workspace output instead of writing to your everyday library. See the [PDF importer](scripts/import-c-library.py) for the expected data format and output locations; run `python -I scripts/import-c-library.py --help` for arguments. Political theory content consists of self-written study summaries and original exercises, with source links and historical verification records retained in the module. The summaries are not verbatim source or textbook passages, an official question bank, or a teacher-approved textbook.

### Structure

```text
Study_Tools/
├─ package.json / modules.json        Shared commands and module registry
├─ 启动学习工作台.cmd                 Windows source launcher
├─ desktop/                          Electron host, IPC, storage, shared UI
├─ scripts/                          Setup, build, verification, import, packaging
├─ tests/                            Host integration tests
├─ 2026_9-21_AlgoPlayground/          Algorithm animations
├─ 2026_9-21_C-Visualizer/            C execution visualization
├─ 2026_9-21_CuinCodeBench/           Programming practice and desktop backend
├─ 2026_9-21_CuinCStructLab/          Data structure courses, labs, and judging
├─ 2026_9-11_Math-Visualizer/         Math; integrated app: mathviz-codex-docs/
├─ 2026_8-3_TODOList/                Study planner
├─ 2026_10-24_QuickNotes/            Quick notes
├─ 2026_10-24_FlashEnglish/          English reading
├─ 2026_10_25_Politics/              Political theory
├─ c-library/ / mini-games/          Study library and learning games
└─ docs/                            Integration notes and historical records
```

### Core architecture

The Electron main process reads `modules.json` and creates separate `WebContentsView` instances, loading modules through the local `study://` protocol. React/Vite apps, Next.js, and static pages build and run separately, keeping their own routes and computation engines. Preload allowlists and main-process IPC provide controlled file, storage, execution, and cross-module operations.

Algorithms and data structures use step/snapshot playback. The workbench C visualizer collects native GCC/GDB traces; its standalone browser version retains the teaching interpreter. Programming practice reuses its Electron backend and SQLite. Math uses `STUDY_TOOLS_BUILD=1` for static export, without a separate Next.js server. The planner copies web resources; notes, English, political theory, the library, and games load static resources directly.

Module internals are documented in their READMEs: [algorithms](2026_9-21_AlgoPlayground/README.md), [C visualizer](2026_9-21_C-Visualizer/README.md), [programming practice](2026_9-21_CuinCodeBench/README.md), [data structures](2026_9-21_CuinCStructLab/README.md), and [math](2026_9-11_Math-Visualizer/mathviz-codex-docs/README.md). Their standalone launch and release instructions do not establish the release status of the full workbench.

### Build and test

Run these commands from the root after installing dependencies:

```powershell
npm run build                 # Build every module that needs compilation
npm run build:math            # Math only
npm run build:planner         # Planner only
npm start -- --build          # Force a full build, then launch
npm run build:native          # Windows resource-limiting launcher; needs MSVC
npm test                      # Root tests/ suite and toolchain checks
npm run verify                # Root tests and module matrix; may take longer
npm run test:e2e              # Electron integration workflows
```

Targeted desktop checks include `npm run test:math`, `test:planner`, `test:notes`, `test:english`, `test:politics`, `test:mini-games`, `test:settings`, and `test:c-native-ui`. Missing required toolchains are recorded as unverified by the root runner, with a nonzero exit code; skipped cases are not proof of success. `verify` runs lint, type checks, and tests according to module capabilities, explicitly marking inapplicable checks for static modules. Evidence is written under `artifacts/`. These commands are entry points, not claims that checks passed in your environment.

Build and check a separate Windows candidate directory:

```powershell
node scripts/package.mjs --output=release/StudyTools-candidate
node scripts/e2e.mjs --packaged --portable-dir=release/StudyTools-candidate
```

Choose a new output directory name. Packaging rebuilds by default, then collects Electron, module resources, and runtime dependencies. Ordinary packages do not include learning data by default. To bundle toolchains, build the native launcher first, then add `--with-toolchains` with a new `--output=release/<name>`. Toolchain preparation requires downloads and preservation of its licenses. Review document, character, and media redistribution rights before release.

### License and third parties

**The repository root currently has no `LICENSE`; a unified license for the workbench has not been selected and must be confirmed by the maintainer.** Five modules retain their own MIT licenses, applicable within their respective scope: [AlgoPlayground](2026_9-21_AlgoPlayground/LICENSE), [C-Visualizer](2026_9-21_C-Visualizer/LICENSE), [CuinCodeBench](2026_9-21_CuinCodeBench/LICENSE), [CuinCStructLab](2026_9-21_CuinCStructLab/LICENSE), and [MathViz](2026_9-11_Math-Visualizer/mathviz-codex-docs/LICENSE).

Third-party code, fonts, and toolchains retain their own terms; see [third-party notices](THIRD_PARTY_NOTICES.md). YunYueSama's [codex-deepseek-pet](https://github.com/YunYueSama/codex-deepseek-pet) uses a custom attribution license requiring the author, repository URL, and [full license](desktop/ui/vendor/codex-deepseek-pet.LICENSE.txt) to be retained; it is not MIT. This public snapshot replaces characters, wallpapers, videos, vocabulary definitions, translated quotations, and textbook companion exercises whose redistribution rights were unverified with original geometric assets and small original examples. Import complete textbooks and personal study materials only when you have the necessary rights. Historical video-production projects are excluded from this source snapshot.

### Contributing

Reproducible problem reports and focused changes are welcome. Include the affected module, system and Node versions, reproduction steps, and expected behavior; remove personal content from logs and screenshots first. Preserve module boundaries, update relevant checks and explanations, and use a separate data directory instead of real learning records for testing. Run the relevant module checks and `git diff --check` before submitting, and preserve existing licenses and third-party attribution.
