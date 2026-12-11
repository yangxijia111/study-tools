# 03 — Technical Architecture

## 1. 总体架构

```mermaid
flowchart LR
  UI[MathLive / React UI] --> MS[Math Service]
  MS --> CE[Compute Engine]
  CE --> MJ[MathJSON]
  MJ --> DM[Domain Model]
  DM --> S[Zustand Store]
  S --> R2[2D Renderer Adapter]
  S --> R3[3D Renderer Adapter]
  R2 --> JXG[JSXGraph]
  R3 --> T[Three.js]
```

## 2. 层级职责

### UI Layer
只负责交互、展示、命令派发，不做复杂数学解析。

### Math Service
负责：
- parse LaTeX；
- normalize；
- MathJSON；
- 符号识别；
- numeric compile；
- domain-safe evaluation；
- calculus operations adapter。

### Domain Layer
平台内部稳定模型。库升级时尽量不影响 UI。

### Store
保存可序列化项目状态与教学状态。

### Renderer Adapters
把 Domain Scene 投影到 JSXGraph/Three.js。

## 3. 客户端边界

MathLive、JSXGraph、Three.js 和 Zustand 工作区属于 Client Components。

建议：

```text
app/
  page.tsx                 Server Component
  lab/
    page.tsx               Server Component shell
    MathLabClient.tsx      "use client"
```

## 4. 依赖方向

允许：

```text
UI -> Application -> Domain <- Adapters
                       ^
                       |
                   Math Service
```

禁止：
- `domain/` import JSXGraph；
- `domain/` import Three.js；
- `math/` import React；
- renderer 直接修改 Zustand 内部对象。

## 5. Command / State flow

示例：用户修改表达式。

```text
MathField input
 -> updateDraftLatex(id, latex)
 -> parseExpression(id)
 -> MathService.parse()
 -> success: updateExpressionSemantic(...)
 -> reconcileParameters(...)
 -> renderer subscription sees revision change
 -> update graph
```

## 6. 版本化 Scene

Store 维护 `sceneRevision`。只有影响绘制的 domain 变化增加 revision。

目的：避免 UI 小状态导致画布重建。

## 7. Worker 预留

MVP 可在主线程执行普通表达式；以下能力必须设计成可迁移 Worker：
- 超高密度采样；
- implicit curve；
- 大型 Taylor/Fourier 数据；
- 复杂符号操作；
- 3D 网格采样。

UI 与计算层之间尽量使用 plain serializable DTO。

## 8. SSR 注意事项

不要在 Server Component 顶层 import 需要 `window`/DOM 的库。如果包 SSR 不安全，使用 client-only module 或 dynamic import。
