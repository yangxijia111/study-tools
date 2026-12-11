# 15 — Performance Specification

## 1. 目标预算

- 普通函数输入 → 可视更新：P95 < 300ms。
- Slider 拖动：尽量保持 50–60fps；低端设备允许降采样。
- 初始 `/lab` 不因 3D 代码显著膨胀。

## 2. 优化顺序

1. 避免不必要 React rerender；
2. 避免 board 重建；
3. debounce parse；
4. 限制 sampling；
5. memoize compiled evaluator；
6. 复杂任务 Worker；
7. 3D lazy load。

## 3. Cache keys

Compiled numeric function 可按：
- normalized MathJSON/expression hash；
- independent variable set；
- engine configuration；

缓存。

参数值不应导致重新 compile，只改变 evaluator bindings。

## 4. Slider

拖动时：
- update value；
- renderer 最多每 animation frame 重绘一次；
- 不触发重新 parse；
- release 后可做高精度 final render。

## 5. Responsive sampling

根据：
- canvas CSS width；
- viewport span；
- function complexity；

确定采样预算，而不是永远固定超高采样。

## 6. Performance tests

建立至少三组 benchmark fixture：
- simple: `sin(x)`；
- medium: `sin(a*x)/(1+x^2)`；
- discontinuous: `tan(x)+1/(x-b)`。
