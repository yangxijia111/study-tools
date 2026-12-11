[中文](#中文) | [English](#english)

# MathViz

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![Node](https://img.shields.io/badge/node-24.19.0-339933?logo=node.js&logoColor=white)
![pnpm](https://img.shields.io/badge/pnpm-12.3.4-F69220?logo=pnpm&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=next.js&logoColor=white)

浏览器中的交互式数学可视化实验室：输入 LaTeX 公式，实时探索二维函数、参数曲线、平面几何、微积分实验与基础三维曲面。

An interactive math visualization lab in the browser: enter LaTeX formulas to explore 2D functions, parametric curves, plane geometry, calculus experiments, and basic 3D surfaces in real time.

## 中文

### 功能

- **按章节学习**：默认按高数教材七章组织入口，提供 14 个已支持的二维知识点演示，以及空间几何与多元函数的三维入口。选择后自动配置公式、实验参数和视口，提供学习目标、操作步骤、观察提示与自测；可搜索知识点。选课后收起目录，上方标签统一切换实验，侧栏只显示当前实验参数；切换时保留控制值。尚未支持的计算功能在各章注明。
- **探索工作台**：统一二维与三维导航，提供四个快速示例和八个可搜索的本地探索示例（点击探索栏或 Ctrl / ⌘ K）；添加时保留已有公式，一键进入对应实验。示例库无需联网，不包含生成式 AI 服务。
- **公式输入**：MathLive 输入框配合页面内数学键盘（x²、sin(x)、a·sin(x)、参数曲线等快捷按键），最多同时编辑 20 个表达式；公式经 Compute Engine 解析校验，出错时保留上一次合法结果。
- **反三角函数**：支持 arcsin、arccos、arctan 绘图和符号求导，也接受 `\sin^{-1}(x)` 等反函数记法；结果以弧度表示，arcsin/arccos 仅绘制输入在 [−1, 1] 内的部分。基础函数提供端点或渐近线标注和“适合函数”视图。
- **二维绘图**：JSXGraph 绘制 y=f(x) 函数与参数曲线 x=x(t), y=y(t)（t 范围可在公式中指定，如 `0\le t\le 4`，默认 [−2π, 2π]）；支持滚轮缩放、拖动平移、双击复位；自动识别自由参数（如 a·sin(x) 中的 a）并以滑块调节，最多 12 个参数。
- **微积分实验**：导数（切线/割线、观察点 x₀ 与逼近步长 Δx）、定积分与黎曼和（分割数、方向、图层）、极限（缺口、跳跃、定义域）、Taylor 多项式（阶数、中心、误差）、Newton 迭代（逐步路径）。
- **平面几何**：在二维工作区中添加点、直线、线段、射线、向量与圆，支持拖动、交点与测量。
- **三维空间**：独立 `/space` 页面（Three.js + WebGL）查看球面、水平平面、旋转抛物面与马鞍面，调节曲面参数、空间点 P 与向量 OP、线框显示与视角；设置仅在当前页面会话内保留。
- **本地保存**：工作区快照经校验后保存到浏览器 localStorage；草稿超过 2048 字符或超出保存上限时界面提示并暂停保存，保留上一次可恢复的记录。
- **无障碍与响应式**：主要流程可键盘操作，数学键盘按键带 `aria-label`，E2E 含 axe 无障碍扫描；桌面与移动视口均有测试覆盖。

### 截图

以下截图来自本地运行的应用，由 Playwright 端到端用例保存：

| 二维实验室：公式输入与数学键盘 | 导数实验：切线与割线 |
| :---: | :---: |
| ![二维实验室界面](docs/screenshots/lab-input.png) | ![导数实验界面](docs/screenshots/derivative-experiment.png) |

仓库目前没有在线演示地址。

### 环境要求

- Node.js 24.19.0（见 [.nvmrc](.nvmrc)）
- pnpm 12.3.4（见 [package.json](package.json) 的 `packageManager` 字段）
- 现代浏览器；三维页面需要 WebGL

### 安装与运行

```bash
pnpm install --frozen-lockfile
pnpm dev
```

打开 <http://localhost:3000>，根路径会自动跳转到 `/lab`。项目运行不需要任何环境变量或后端服务。

基本用法：先在「按章节学习」中选择正在学的知识点，按观察卡调整滑块并展开自测答案。比如第一章的 `sin(x)/x` 极限演示，或第二章的割线与切线演示。点击「找到本课控制区」可定位到对应操作。也可切换「自由探索」，在表达式中输入自己的公式（如 `x^3` 或 `x=t^2+1,y=4t-t^2`）。选课不会覆盖已有公式和草稿；重开同一公式会复用现有行。修改公式或切换实验后，原课程观察卡会撤下，可继续探索或重新打开演示。工作区自动保存，当前课程选择与自测展开状态只在本次页面停留中保留。

### 生产构建与部署

```bash
pnpm build
pnpm start
```

仓库中未包含针对具体线上平台的部署配置。

### 质量检查

```bash
pnpm typecheck   # TypeScript 类型检查
pnpm lint        # ESLint
pnpm test        # Vitest 单元与组件测试
pnpm test:e2e    # Playwright 端到端测试（桌面 + 移动视口）
```

E2E 需要先执行 `pnpm build`：它通过 `next start` 在 `127.0.0.1:3100` 启动生产构建，并需要安装 Playwright 的 Chromium 浏览器。配置见 [playwright.config.ts](playwright.config.ts)。

### 项目结构

```text
src/app/         Next.js App Router 页面（/ 重定向到 /lab，另有 /lab、/space）
src/components/  公式输入、数学键盘、绘图、参数与实验面板
src/domain/      可序列化的表达式、场景与几何模型
src/math/        表达式解析、编译与数值计算（采样、微积分实验）
src/renderers/   JSXGraph（二维）与 Three.js（三维）渲染适配层
src/stores/      Zustand 状态管理与本地持久化
src/i18n/        界面文案
public/mathlive/ MathLive 字体及许可文件
tests/e2e/        Playwright 端到端测试
docs/             需求、设计与各阶段实现记录（42 篇）
templates/        Issue 与 PR 模板
```

### 工作原理

LaTeX 输入经 Compute Engine 解析为 MathJSON 并校验，进入可序列化的领域模型，再由渲染适配层绘制：二维使用 JSXGraph，三维使用 Three.js。界面组件不直接持有渲染器实例，渲染器可依据场景模型重建可视化。二维工作区由 Zustand 管理，快照经结构与长度校验后存入 localStorage，保存与恢复使用同一套校验，异常草稿不会覆盖已有记录。

主要数值限制（见 [src/lib/limits.ts](src/lib/limits.ts)）：表达式 2048 字符、1000 个 MathJSON 节点、64 层深度、12 个自由参数、5000 个采样点。数值绘图使用有限采样预算，不保证识别任意高频振荡、无限窄特征或所有奇点；数值实验不构成数学证明。

### 贡献

欢迎通过 Issue 报告可复现的问题，或提交 Pull Request。提交前请运行上述相关检查；工程约束见 [工程规范](docs/18_ENGINEERING_STANDARDS.md)，Issue 与 PR 模板在 [templates/](templates/)。后续方向记录在 [docs/21_ROADMAP.md](docs/21_ROADMAP.md)，其中的规划不代表已实现功能。

### 协议与致谢

项目源码采用 [MIT License](LICENSE)；[public/mathlive/](public/mathlive/) 下的字体资源附有独立许可文件。感谢 Next.js、React、TypeScript、Tailwind CSS、MathLive、Compute Engine、JSXGraph、Three.js、Zustand、Vitest 和 Playwright 等开源项目。

## English

### Features

- **Curriculum-guided learning**: seven calculus chapters organize 14 supported 2D demonstrations and links to preset 3D surfaces. Lessons configure their formula, experiment settings, and viewport, then provide a goal, action, observation, and self-check. Existing formulas and drafts are preserved; unsupported chapter features are stated explicitly. Switch to free exploration to enter your own formulas.
- **Formula input**: MathLive input fields with an on-page math keyboard (shortcuts such as x², sin(x), a·sin(x), and parametric curves), editing up to 20 expressions at once. Formulas are parsed and validated with Compute Engine, and the last valid result is kept when a formula has errors.
- **Inverse trigonometric functions**: Plot and symbolically differentiate arcsin, arccos, and arctan, including notation such as `\sin^{-1}(x)`. Results are in radians; arcsin/arccos are plotted only for inputs within [−1, 1]. Basic functions include endpoint or asymptote annotations and a fitted view.
- **2D plotting**: JSXGraph renders y=f(x) functions and parametric curves x=x(t), y=y(t) (the t range can be given in the formula, e.g. `0\le t\le 4`, defaulting to [−2π, 2π]). Zoom with the wheel, pan by dragging, double-click to reset. Free parameters (such as the a in a·sin(x)) are detected automatically and adjustable via sliders, up to 12 parameters.
- **Calculus experiments**: derivatives (tangent/secant lines, observation point x₀ and approach step Δx), definite integrals and Riemann sums (subdivisions, direction, layers), limits (holes, jumps, domains), Taylor polynomials (order, center, error), and Newton iteration (step-by-step path).
- **Plane geometry**: add points, lines, segments, rays, vectors, and circles in the 2D workspace, with dragging, intersections, and measurements.
- **3D space**: a separate `/space` page (Three.js + WebGL) for spheres, horizontal planes, paraboloids, and saddle surfaces, with adjustable surface parameters, a space point P with vector OP, wireframe display, and camera views. Its settings last only for the current page session.
- **Local persistence**: workspace snapshots are validated before being saved to browser localStorage. If a draft exceeds 2,048 characters or the save limits, a notice appears and saving pauses, preserving the last recoverable snapshot.
- **Accessibility and responsive design**: main flows are keyboard operable, math keyboard keys carry `aria-label`s, E2E includes axe accessibility scans, and both desktop and mobile viewports are covered by tests.

### Screenshots

The screenshots below come from the locally running app, saved by the Playwright end-to-end tests:

| 2D lab: formula input and math keyboard | Derivative experiment: tangent and secant lines |
| :---: | :---: |
| ![2D lab UI](docs/screenshots/lab-input.png) | ![Derivative experiment UI](docs/screenshots/derivative-experiment.png) |

The repository currently has no hosted demo URL.

### Requirements

- Node.js 24.19.0 (see [.nvmrc](.nvmrc))
- pnpm 12.3.4 (see the `packageManager` field in [package.json](package.json))
- A modern browser; the 3D page requires WebGL

### Installation and usage

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Open <http://localhost:3000>; the root path redirects to `/lab`. The project needs no environment variables or backend services to run.

Basic usage: enter a formula in the Expressions panel on the left (such as `x^3` or `x=t^2+1,y=4t-t^2`) and the graph appears on the right. You can add expressions, adjust parameter sliders, enable the experiment panels, or open the 3D space lab from the top-right button.

### Build and deploy

```bash
pnpm build
pnpm start
```

The repository does not include deployment configuration for any specific hosting platform.

### Quality checks

```bash
pnpm typecheck   # TypeScript type checking
pnpm lint        # ESLint
pnpm test        # Vitest unit and component tests
pnpm test:e2e    # Playwright end-to-end tests (desktop + mobile viewports)
```

E2E requires `pnpm build` first: it starts the production build with `next start` on `127.0.0.1:3100` and needs the Playwright Chromium browser installed. See [playwright.config.ts](playwright.config.ts).

### Project structure

```text
src/app/         Next.js App Router pages (/ redirects to /lab; also /lab, /space)
src/components/  Formula input, math keyboard, plotting, parameter, and experiment panels
src/domain/      Serializable expression, scene, and geometry models
src/math/        Expression parsing, compilation, and numerical computation (sampling, calculus experiments)
src/renderers/   JSXGraph (2D) and Three.js (3D) renderer adapters
src/stores/      Zustand state management and local persistence
src/i18n/        UI strings
public/mathlive/ MathLive fonts and their license file
tests/e2e/       Playwright end-to-end tests
docs/            Requirements, design, and phase implementation notes (42 documents)
templates/       Issue and PR templates
```

### How it works

LaTeX input is parsed into MathJSON by Compute Engine and validated before entering the serializable domain model, which renderer adapters then draw: JSXGraph for 2D and Three.js for 3D. UI components never hold renderer instances directly, and a renderer can rebuild the visualization from the scene model. The 2D workspace is managed by Zustand, and snapshots are stored in localStorage after structure and length validation — the same validation used on restore, so a broken draft never overwrites an existing record.

Main numerical limits (see [src/lib/limits.ts](src/lib/limits.ts)): 2,048 characters per expression, 1,000 MathJSON nodes, 64 levels of depth, 12 free parameters, and 5,000 sample points. Numerical plotting uses a finite sampling budget and does not guarantee detection of arbitrary high-frequency oscillations, infinitely narrow features, or all singularities; numerical experiments do not constitute mathematical proofs.

### Contributing

Reproducible bug reports and Pull Requests are welcome. Please run the relevant checks above before submitting. Engineering constraints are documented in [Engineering Standards](docs/18_ENGINEERING_STANDARDS.md), and Issue/PR templates live in [templates/](templates/). Future directions are recorded in [docs/21_ROADMAP.md](docs/21_ROADMAP.md); planned work is not implemented functionality.

### License and acknowledgements

The project source code is under the [MIT License](LICENSE); the font assets under [public/mathlive/](public/mathlive/) include a separate license file. Thanks to the open-source projects Next.js, React, TypeScript, Tailwind CSS, MathLive, Compute Engine, JSXGraph, Three.js, Zustand, Vitest, and Playwright.
