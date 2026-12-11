# 07 — Math Keyboard Specification

## 1. 目标

用户无需记忆 LaTeX 即可输入常见高等数学符号，并保证插入后光标位置符合数学输入习惯。

## 2. 键盘分组

### Basic
`0–9`, `.`, `+`, `−`, `×`, `÷`, `=`, `(`, `)`, comma

### Algebra
- fraction
- square
- generic power
- square root
- nth root
- absolute value
- inverse
- factorial

### Functions
- sin, cos, tan
- arcsin, arccos, arctan
- ln, log
- exp

### Calculus
- limit
- derivative notation
- integral
- definite integral
- sum
- product
- infinity
- partial derivative

### Constants / Greek
- π, e
- α β γ Δ θ λ μ σ φ ω

## 3. 插入语义

每个 key definition 至少包含：

```ts
interface MathKeyDefinition {
  id: string;
  label: string;
  ariaLabel: string;
  latex: string;
  group: KeyboardGroup;
}
```

复杂模板应通过 MathLive 的 placeholder/command 能力实现，不通过字符串拼接猜光标位置。

例：
- square：当前选择 → `(#@)^2` 或 MathLive 推荐等价模板；
- power：`#@^{#?}`；
- fraction：`\\frac{#@}{#?}`；
- sqrt：`\\sqrt{#@}`；
- definite integral：`\\int_{#?}^{#?} #@ \\, d#?`。

具体模板以项目中安装版本的 MathLive 官方 API 为准。

## 4. Contextual keyboard

Graph 模式默认突出 Basic / Algebra / Functions。
Integral 模式可自动切到 Calculus tab，但不能强制覆盖用户手动选择。

## 5. 物理键盘

- 物理键盘继续由 MathLive 处理；
- 自定义虚拟键盘不能阻断 Tab、Arrow、Backspace 等正常编辑；
- 全局快捷键不得在 MathField 聚焦时劫持数学编辑行为。

## 6. 移动端

- 单键触控目标 >= 44x44 CSS px；
- 横向分组可滚动，整个页面不能横向溢出；
- 键盘高度可折叠；
- 尽量避免同时弹系统文本键盘和数学虚拟键盘造成可视区域过小。

## 7. Accessibility

- 每个按钮 `aria-label` 描述动作，如“插入平方根”，而不是只读 `√`；
- tab 有选中状态；
- 键盘可以通过 Tab/Arrow 操作。
