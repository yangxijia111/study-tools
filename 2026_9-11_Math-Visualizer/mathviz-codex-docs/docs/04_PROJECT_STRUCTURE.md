# 04 — Project Structure

```text
src/
├─ app/
│  ├─ layout.tsx
│  ├─ page.tsx
│  └─ lab/
│     ├─ page.tsx
│     └─ MathLabClient.tsx
│
├─ components/
│  ├─ math-input/
│  │  ├─ MathField.tsx
│  │  └─ ExpressionRow.tsx
│  ├─ math-keyboard/
│  │  ├─ MathKeyboard.tsx
│  │  ├─ KeyboardTab.tsx
│  │  └─ key-definitions.ts
│  ├─ graph/
│  │  ├─ Graph2D.tsx
│  │  ├─ GraphToolbar.tsx
│  │  └─ CoordinateReadout.tsx
│  ├─ parameters/
│  │  └─ ParameterSlider.tsx
│  └─ calculus/
│     ├─ DerivativePanel.tsx
│     ├─ IntegralPanel.tsx
│     ├─ LimitPanel.tsx
│     └─ TaylorPanel.tsx
│
├─ domain/
│  ├─ expression.ts
│  ├─ math-object.ts
│  ├─ parameter.ts
│  ├─ scene.ts
│  ├─ calculus.ts
│  └─ ids.ts
│
├─ math/
│  ├─ engine.ts
│  ├─ parser.ts
│  ├─ compiler.ts
│  ├─ symbols.ts
│  ├─ validation.ts
│  ├─ sampling.ts
│  └─ calculus.ts
│
├─ renderers/
│  ├─ jsxgraph/
│  │  ├─ board-adapter.ts
│  │  ├─ function-renderer.ts
│  │  ├─ geometry-renderer.ts
│  │  └─ calculus-renderer.ts
│  └─ three/
│     ├─ scene-adapter.ts
│     ├─ surface-renderer.ts
│     └─ camera-controller.ts
│
├─ stores/
│  ├─ lab-store.ts
│  ├─ selectors.ts
│  └─ actions.ts
│
├─ lib/
│  ├─ debounce.ts
│  ├─ result.ts
│  └─ limits.ts
│
├─ styles/
│  └─ globals.css
│
└─ test/
   ├─ fixtures/
   └─ helpers/

tests/
├─ e2e/
└─ visual/
```

## 规则

- 一个目录只承担一个技术或领域职责。
- `components` 不成为“所有代码垃圾桶”。
- renderer 私有 helper 留在 renderer 内。
- math pure function 尽量不依赖浏览器。
- 公共类型来自 `domain`，不是第三方库类型。
