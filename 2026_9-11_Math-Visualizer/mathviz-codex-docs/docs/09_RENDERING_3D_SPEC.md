# 09 — 3D Rendering Specification (Three.js)

## 1. Phase 4 才进入主开发

MVP 不加载 Three.js 主包到核心 Graph 页面首屏 bundle。

## 2. 支持目标

- `z=f(x,y)` surface；
- 参数曲面；
- 空间点/线/向量；
- 切平面；
- 梯度箭头；
- 可选 wireframe / grid；
- 相机 orbit / zoom / pan。

## 3. Adapter

```ts
interface Renderer3D {
  mount(container: HTMLElement): Promise<void>;
  render(scene: MathScene): void;
  resize(): void;
  pause(): void;
  resume(): void;
  destroy(): void;
}
```

## 4. Camera

使用 OrbitControls 或等价官方 addon：
- Orbit；
- Zoom/Dolly；
- Pan；
- Reset。

默认不开 autoRotate。

## 5. Surface sampling

对 `z=f(x,y)`：
- x/y domain 有硬范围；
- grid resolution 有上限；
- 非有限 z 产生 hole，而不是巨大三角面；
- 极端 z 需 clipping/normalization 策略。

## 6. Render loop

- 用户交互或动画时 continuous loop；
- 静止状态可按需 render，节省资源；
- 页面隐藏时 pause；
- unmount cancelAnimationFrame。

## 7. WebGL fallback

若 WebGL/必要能力不可用：
- 显示明确不支持提示；
- 不影响 2D 功能；
- 不自动崩溃或无限重试。

## 8. React integration

Three.js Scene/Camera/Mesh 放在 ref/adapter 内，不放 React state/Zustand。
