# 08 — 2D Rendering Specification (JSXGraph)

## 1. 适用范围

- 函数图像；
- 点/线/圆/向量；
- 导数/切线/割线；
- 积分区域和 Riemann sum；
- 极限演示；
- 解析几何。

## 2. Adapter boundary

```ts
interface Renderer2D {
  mount(container: HTMLElement): void;
  render(scene: MathScene): void;
  resize(): void;
  resetView(): void;
  destroy(): void;
}
```

React 只管理 adapter 生命周期。

## 3. Board lifecycle

- mount 时创建一次 board；
- 普通表达式变更优先更新/替换相关 graph element；
- 不因 hover、panel 展开等 UI 状态重建 board；
- unmount 时释放 board 和自建 listener。

## 4. Function graph

函数 renderer 接收 `NumericFunction1D`，不直接 parse LaTeX。

### 不连续处理
必须避免以下错误：
- `1/x` 在 0 两侧连直线；
- `tan(x)` 穿越渐近线；
- `sqrt(x)` 在负半轴产生 NaN 路径。

### 反三角函数的端点与渐近线

基础 `arcsin(x)`、`arccos(x)` 的闭区间端点使用精确坐标参与采样，并以带坐标标签的实心点显示；`x=±1` 不是渐近线。基础 `arctan(x)` 使用独立虚线标出 `y=±π/2` 的水平渐近线，不添加有限端点，也不人为移动函数值制造间隙。极远处可能因像素或浮点精度看起来贴线。

标注由数学服务从已验证的 MathJSON 推导，renderer adapter 负责生命周期；只标注当前选中的可见公式。切换、隐藏或删除公式时撤下旧标注。平移、缩放、resize 时复用并更新图形，不重建 board。

这三种基础函数提供“适合函数”按钮，主动切换到便于观察端点或渐近趋势的范围，并显示对应数学说明；输入公式不会自动覆盖用户视口。复合或变换后的公式仍正常绘图，不套用基础函数的固定坐标标注。

## 5. Sampling

MVP 可利用 JSXGraph functiongraph 的能力，但需在 adapter 层保留自定义采样接口，为后续 discontinuity-aware rendering 和 worker 做准备。

## 6. Viewport synchronization

JSXGraph board viewport 改变后，节流写回 `Viewport2D`。
外部 reset/set viewport 时更新 board。
避免循环同步：必须区分 `source = user | store`。

## 7. Style token

Domain 不保存具体颜色字符串，而保存 `styleToken`。Renderer 从主题 palette 解析视觉样式。

好处：暗色模式/主题切换不污染业务数据。

## 8. Layer order

建议：
1. grid / axes；
2. integral fills；
3. normal function curves；
4. helper lines；
5. selected function；
6. points/handles；
7. labels/readout。

## 9. Geometry constraints

几何对象依赖关系必须存在 domain model，例如圆由 center/radius point 构成，而不是只在 JSXGraph 内隐式存在。

## 10. Renderer failure

单个对象渲染失败不得摧毁整个 Board。捕获并上报 `RenderIssue`，该对象标为不可绘制。
