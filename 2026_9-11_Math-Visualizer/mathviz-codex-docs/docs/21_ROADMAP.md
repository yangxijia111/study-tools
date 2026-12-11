# 21 — Roadmap

## Phase 0 — Foundation

交付：
- Next + TS + Tailwind；
- lint/typecheck/test；
- basic layout；
- AGENTS/CI。

Exit：CI 通过，`/lab` 可打开。

## Phase 1 — MVP Graph Lab

### 1A Math input
MathLive、keyboard、expression rows。

### 1B Math engine
parse、MathJSON、compile、validation、parameter discovery。

### 1C 2D renderer
JSXGraph board、函数、多图、viewport。

### 1D Parameters
auto Slider、实时更新。

### 1E Polish
errors、responsive、persistence、E2E。

Exit：完成 PRD MVP。

## Phase 2 — Calculus Lab

顺序：
1. derivative；
2. integral/Riemann；
3. limit；
4. Taylor；
5. Newton。

## Phase 3 — Geometry

点 → 线 → 圆 → 向量 → 约束/交点 → 测量。

## Phase 4 — 3D

lazy-loaded Three.js；surface → camera → parameters → tangent plane/gradient。

## Phase 5 — Learning Platform

课程内容、示例库、分享、账号、学习记录。

## Phase 6 — Intelligent Tutor（可选）

AI 解释只建立在稳定数学模型上，不让 LLM 直接决定绘图数值结果。
