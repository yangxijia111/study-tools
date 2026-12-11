# 18 — Engineering Standards

## 1. TypeScript

- strict mode；
- import type；
- no implicit any；
- exhaustive `switch` 对 union；
- domain error 用 Result/typed error，不用到处 throw string。

## 2. Naming

- Component：PascalCase；
- hook：`useXxx`；
- domain type：`XxxState`, `XxxObject`；
- action：动词开头；
- predicate：`is/has/can`。

## 3. Pure functions

数学和领域逻辑优先 pure function，可独立测试。

## 4. Comments

注释解释“为什么”，不重复代码。
复杂数学算法需说明：
- 假设；
- 算法；
- 精度/边界；
- 参考。

## 5. Dependency wrapper

第三方关键库通过 adapter/service 封装：
- Compute Engine → `math/engine.ts`
- JSXGraph → `renderers/jsxgraph/*`
- Three.js → `renderers/three/*`

## 6. Formatting / lint

建议：
- ESLint（Next 官方基础）；
- Prettier 或项目统一 formatter；
- `lint`, `typecheck`, `test` 都是 CI required。

## 7. Logging

生产代码不散落 `console.log`。
统一 logger 可按环境禁用 debug。
