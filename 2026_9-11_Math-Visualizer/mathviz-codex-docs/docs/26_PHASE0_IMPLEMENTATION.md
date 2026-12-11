# Phase 0 开发记录

本阶段实现 EPIC A，不提前实现 Phase 1。

## 实现范围

- 官方 create-next-app 模板：Next.js App Router、React、TypeScript strict、Tailwind 4。
- 根路径跳转到 /lab；中文响应式实验室布局，明确标注占位功能。
- 预留 domain、math、renderers、stores 和组件目录；未添加数学库。
- Vitest + Testing Library 组件 smoke、Playwright 桌面与手机 smoke。
- GitHub Actions：锁文件安装、lint、typecheck、test、build、E2E。
- 无外部字体请求、无后端、无密钥。

## 运行

在 mathviz-codex-docs 目录运行：

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

访问 http://localhost:3000/lab。

验证：

```powershell
pnpm lint
pnpm typecheck
pnpm test
pnpm build
$env:PLAYWRIGHT_CHANNEL = 'chrome'
pnpm test:e2e
```

本机 E2E 可使用现有 Chrome，测试使用独立临时配置，不连接用户浏览器资料。没有 Chrome 时，可将 PLAYWRIGHT_BROWSERS_PATH 设置为项目内 .browser-cache 后运行 pnpm exec playwright install chromium；CI 使用 Playwright Chromium。

## 文件分组

- src/app：路由、页面元数据和全局布局。
- src/components/lab、src/styles：实验室静态布局与响应式样式。
- src/test、tests/e2e：组件和浏览器测试。
- package.json、pnpm-lock.yaml、pnpm-workspace.yaml、.nvmrc：依赖与环境。
- vitest.config.ts、playwright.config.ts、eslint.config.mjs、tsconfig.json：检查配置。
- .github/workflows/ci.yml：持续集成。

## 已知边界

数学输入、专用键盘、绘图、参数滑块尚未启用。没有提供模拟可用的功能按钮。
项目内 .install-backup 为修复安装失败保留的依赖残留，不属于源码，不提交。
依赖和缓存目录由项目内的 pnpm-workspace.yaml 配置；安装后可检查路径是否位于项目内。

## 下一步

从 B-001 开始实现领域模型和数学引擎，任务划分见 `22_BACKLOG.md`。

## 验证结果（2026-09-11）

- pnpm peers check：无 peer dependency 冲突。
- pnpm lint：通过。
- pnpm typecheck：通过。
- pnpm test：2 个测试文件，3 项通过。
- pnpm build：通过，/ 与 /lab 页面生成成功。
- PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e：桌面与手机共 2 项通过；无 console error/pageerror，无横向溢出，键盘跳转通过。
- CI 配置已提供，尚未推送至 GitHub，因此未宣称远端 CI 已运行。

