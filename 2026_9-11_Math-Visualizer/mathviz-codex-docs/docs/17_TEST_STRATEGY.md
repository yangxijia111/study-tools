# 17 — Test Strategy

## 1. 测试层级

### Unit
对象：math/domain pure functions。

重点：
- parse wrapper；
- symbol discovery；
- parameter reconciliation；
- viewport validation；
- safe numeric evaluator；
- snapshot migration。

### Component
对象：
- ExpressionRow；
- ParameterSlider；
- MathKeyboard；
- mode panels。

### Integration
对象：MathField → parser → store → renderer adapter mock。

### E2E
Playwright 覆盖主流程。

## 2. 必须的数学 fixtures

| 类型 | 输入 | 预期 |
|---|---|---|
| polynomial | `x^2` | valid |
| parameter | `a x^2+b` | params a,b |
| reciprocal | `1/x` | discontinuity at 0 |
| root | `sqrt(x)` | no real plot x<0 |
| log | `ln(x)` | no real plot x<=0 |
| trig | `sin(x)` | valid |
| asymptote | `tan(x)` | no cross-asymptote segment |
| malformed | unmatched bracket | invalid, recoverable |
| too complex | generated deep AST | TOO_COMPLEX |

## 3. MVP E2E cases

1. 打开 `/lab`，出现坐标系。
2. 输入 `x^2`，出现图像且无 error。
3. 输入第二条 `sin(x)`，两条共存。
4. 隐藏第一条，只剩第二条。
5. 输入 `a*x`，自动出现 parameter `a`。
6. 拖动 `a`，图像变化且 input 不丢 focus。
7. 输入非法公式，显示 error，之前合法图像保持。
8. 删除表达式，对应图像消失。
9. reset viewport 生效。
10. 手机 viewport 下键盘可用且页面无横向溢出。

## 4. Renderer testing

JSXGraph 本体不必逐像素 unit test；测试 adapter command/scene mapping，并通过少量 Playwright/visual snapshot 验证真实画布。

## 5. Floating point

不要用严格等于比较数值算法结果；统一 helpers：

```ts
expectClose(actual, expected, tolerance)
```

容差根据算法语义设置，不全局一个魔法值。

## 6. Regression

每个生产 bug 都添加 fixture + 测试编号，防止重复出现。
