# 06 — Mathematical Expression Specification

## 1. 核心约定

- MathLive 负责输入和 LaTeX 编辑。
- Compute Engine 负责 LaTeX → semantic expression → MathJSON。
- LaTeX 不直接作为 renderer 的计算输入。
- MathJSON 是跨层语义交换格式。

## 2. MVP 接受的函数形式

优先支持：
- `x^n`
- `a*x+b`
- `1/x`
- `sqrt(x)`
- `abs(x)`
- `sin(x)`, `cos(x)`, `tan(x)`
- `arcsin(x)`, `arccos(x)`, `arctan(x)`（LaTeX 输入 `\arcsin(x)` 等，也支持 `\sin^{-1}(x)` 等反函数记法）
- `exp(x)` / `e^x`
- `ln(x)`, `log(x)`（必须在 UI 文档中定义底数语义）
- 有限组合和嵌套。

MVP 默认一个独立变量：`x`。

## 3. Parse result

```ts
interface ParseResult {
  rawLatex: string;
  normalizedLatex: string;
  mathJson: unknown;
  symbols: string[];
  independentVariables: string[];
  freeParameters: string[];
}
```

## 4. Symbol classification

保留符号：
- `x`：MVP 自变量；
- `e`, `pi` / `π`：常量；
- 内建函数名不属于参数。

其余未绑定符号默认作为参数候选，但必须经过：
- 有效标识符检查；
- reserved name 检查；
- 数量上限检查。

例：
- `a x^2+b` → parameters `[a,b]`；
- `sin(k x + phi)` → `[k,phi]`；
- `sin(x)` → `[]`。

## 5. Expression pipeline

```text
raw LaTeX
 -> parse
 -> semantic validation
 -> normalized expression
 -> discover symbols
 -> reconcile parameters
 -> compile numeric evaluator
 -> safe evaluate/sampling
```

## 6. Numeric evaluator API

```ts
type ParameterBindings = Readonly<Record<string, number>>;

type NumericFunction1D = (
  x: number,
  parameters: ParameterBindings
) => number | null;
```

`null` 表示该采样点不可绘制：定义域错误、非有限数、非实数或计算失败。

不允许让 `NaN`/`Infinity` 直接进入 renderer。

## 7. Domain behavior

### `1/x`
在 `x=0` 不连接左右两侧曲线。

### `sqrt(x)`
对实数模式，`x<0` 返回不可绘制。

### `log(x)`
`x<=0` 不可绘制。

### `tan(x)`
靠近渐近线时必须通过 discontinuity detection 断线。

### 反三角函数
`arcsin`、`arccos` 的实数输入范围为闭区间 `[−1, 1]`，区间外返回 `null`，不裁剪为端点值。`arctan` 接受全部有限实数。结果均为弧度；主值范围分别为 `[−π/2, π/2]`、`[0, π]`、`(−π/2, π/2)`，极大输入的浮点结果可能舍入到 `arctan` 的极限值。

三者支持组合、自由参数、参数曲线及符号链式求导。`arcsin`、`arccos` 在输入等于 ±1 时可以绘图，但导数不为有限值，不显示切线。

## 8. Discontinuity strategy

简单固定采样会在渐近线两侧错误连线。Renderer sampling 至少检查：
- 非有限值；
- 相邻 y 跳跃相对当前 viewport 高度过大；
- 中点采样与端点插值严重不一致时自适应细分。

## 9. Complexity limits

建议 MVP：
- LaTeX 长度：<= 2048 chars；
- AST/MathJSON 最大节点：1000；
- 自由参数数：<= 12；
- 函数嵌套深度：<= 64；
- 单表达式采样预算：默认 <= 5000 evaluate / update。

超限返回 `TOO_COMPLEX`，不崩溃。

## 10. Debounce

- 输入事件立即更新 raw UI；
- 解析默认 debounce 100ms；
- parameter Slider 不使用同样高 debounce，应可 requestAnimationFrame/短节流更新。

## 11. Equality / assignment

MVP 推荐 UI 把表达式视作 RHS：用户可以输入 `x^2`；界面展示前缀 `y=`。

若允许输入 `y=x^2`，parser adapter 需提取 RHS，并仅接受：
- left side exactly `y`；
- 一个等号；
- RHS 可数值化。

## 12. Symbolic calculus

导数、积分等功能通过 Math Service adapter 调用 Compute Engine。业务代码不直接散落调用第三方 API，以便升级和替换。
