# 10 — Calculus Visualization Specification

## 1. 设计准则

每个模块至少有：
- 数学对象；
- 可操控变量；
- 可视变化；
- 数值/符号读数；
- 一句教学解释。

## 2. Derivative

### 控制量
- `x0`
- `Δx`
- show secant/tangent/derivative curve

### 可视元素
- A = `(x0, f(x0))`
- B = `(x0+Δx, f(x0+Δx))`
- secant line AB
- tangent at x0
- slope readout

### 读数

```text
secant slope = [f(x0+Δx)-f(x0)] / Δx
symbolic derivative at x0 = f'(x0)
```

若符号导数不可用，仍可展示数值近似，但必须标注“numerical approximation”。

## 3. Integral

控制：`a,b,n,method`。

显示：
- 曲线；
- `[a,b]` 区域；
- Riemann rectangles；
- Riemann sum；
- 可用时显示符号/数值积分结果。

`a>b` 时 UI 可自动交换或按有向积分处理；项目必须固定一种规则，推荐按有向积分，并在面积视觉层单独解释。

## 4. Limit

例如 `x -> c`：
- 左侧点 `c-h`；
- 右侧点 `c+h`；
- h slider 对数尺度可选；
- 展示 `f(c-h)` / `f(c+h)`；
- 对 removable discontinuity 显示 open point；
- 不把数值“接近”误标成严格证明。

## 5. Taylor

控制：
- center `a`；
- order `n`。

显示：
- 原函数；
- Taylor polynomial；
- 当前 order；
- 可选误差曲线。

限制最大 order，避免符号爆炸。

## 6. Newton Method

控制：initial x0、iterations。
显示 tangent → x-intercept 的迭代路径。
遇到 derivative≈0 或发散时停止并说明原因。

## 7. 教学状态持久化

切换 Graph → Derivative → Graph → Derivative 时尽量恢复当前教学控制值。
