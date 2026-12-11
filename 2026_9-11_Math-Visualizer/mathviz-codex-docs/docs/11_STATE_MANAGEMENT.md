# 11 — State Management Specification

## 1. Store slices

推荐单 store + logical slices：

```ts
interface LabStore {
  expressions: ExpressionSlice;
  parameters: ParameterSlice;
  scene: SceneSlice;
  lessons: LessonSlice;
  preferences: PreferenceSlice;
}
```

## 2. Store 中应该存在

- expressions metadata；
- parameter values；
- active expression/object；
- viewport；
- lab mode；
- lesson controls；
- user preferences。

## 3. Store 中禁止存在

- HTMLElement；
- MathLive element ref；
- JSXGraph Board/Object；
- Three.js Scene/Mesh/Camera；
- Compute Engine Expression 实例；
- Promise；
- AbortController。

## 4. Actions

示例：

```ts
addExpression()
removeExpression(id)
setDraftLatex(id, latex)
commitParsedExpression(id, result)
setExpressionError(id, error)
setParameter(name, value)
setParameterRange(name, range)
setViewport2D(viewport)
setMode(mode)
```

## 5. Reconcile parameters

统一 pure function：

```ts
reconcileParameters(
  current: Record<string, ParameterState>,
  referencedNames: string[]
): Record<string, ParameterState>
```

全局收集所有有效表达式引用参数，而不是每行独立删除参数。

## 6. Selectors

- `selectVisibleFunctions`
- `selectActiveParameters`
- `selectExpressionById`
- `selectSceneRevision`

组件订阅最小 slice，避免输入一字符让全树 rerender。

## 7. Undo/Redo

MVP 可不做完整 history，但 action 设计必须允许 Phase 2 加 history middleware。参数 Slider 连续拖动应合并成一个 history transaction。
