# 20 — Environment & Dependency Baseline

## 1. Runtime

建议：
- Node.js：使用当前受支持 LTS，并在 `.nvmrc` / `.tool-versions` 固定；
- package manager：pnpm；
- lockfile 必须提交。

## 2. 核心依赖基线（2026-09-11 核验）

> 这些是文档生成时的公开最新/当前版本参考；真正初始化仓库时 Codex 仍应检查 Next/React peer compatibility，并通过 lockfile 固定最终版本。

- Next.js: `16.3.4`
- React: 使用与 Next.js 当前稳定支持相匹配的 React 19.x，不盲目追 canary
- MathLive: `0.110.0`
- `@cortex-js/compute-engine`: `0.128.4`
- JSXGraph: `1.13.3`
- Three.js: `0.186.0`
- Zustand: `5.0.15`
- Tailwind CSS: `4.3.3`

## 3. Dev dependencies

建议：
- TypeScript
- ESLint
- Vitest
- `@testing-library/react`
- `@testing-library/user-event`
- Playwright

## 4. 安装策略

先用 Next 官方 create-next-app 建立兼容矩阵，再加入数学库。不要手工拼一个可能冲突的 React/Next 组合。

## 5. Scripts

至少：

```json
{
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "lint": "eslint .",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:watch": "vitest",
    "test:e2e": "playwright test"
  }
}
```

## 6. 环境变量

MVP 核心功能不依赖 secret。若后续接 analytics/backend，使用 `.env.local`，提供 `.env.example`，禁止提交 secret。
