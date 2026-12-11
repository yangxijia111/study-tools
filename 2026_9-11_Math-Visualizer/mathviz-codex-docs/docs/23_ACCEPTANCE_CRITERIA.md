# 23 — Acceptance Criteria

## 1. MVP Release Gate

### Input
- [x] MathLive 可输入普通和模板公式。
- [x] 数学键盘包含 Basic/Algebra/Functions/Calculus/Constants。
- [x] 手机上可正常点击。

### Parse
- [x] `x^2`, `sin(x)`, `1/x`, `sqrt(x)`, `ln(x)` 正确解析。
- [x] `a*x+b` 自动识别 a,b。
- [x] 非法输入有 typed error。
- [x] 无 `eval` / user JS execution。

### 2D
- [x] 多函数绘制。
- [x] 可显隐/删除。
- [x] zoom/pan/reset。
- [x] `1/x`、`tan(x)` 不发生明显跨渐近线错误连接。
- [x] 定义域外不绘制。

### Parameters
- [x] 自动生成 Slider。
- [x] 拖动实时更新。
- [x] 参数未变名时重解析保留值。
- [x] 多表达式共享同名参数。

### Error recovery
- [x] 从合法公式改成非法公式时，页面不崩溃。
- [x] 保留最后合法图像。
- [x] 改回合法公式自动恢复。

### Engineering
- [x] typecheck green。
- [x] lint green。
- [x] unit/component green。
- [x] required E2E green。
- [x] build green。
- [x] 无阻塞级 a11y 问题。

验收证据和自动检测范围见 [Phase 1D 验收记录](30_PHASE1D_MVP_ACCEPTANCE.md)。

## 2. Phase 2 Gate

每个教学模块都必须：
- [ ] 有独立 domain state；
- [ ] 至少一个 Slider/drag 控制；
- [ ] 显示数学读数；
- [ ] 覆盖错误/边界输入；
- [ ] 不声称数值近似等同严格证明。

## 3. Phase 4 Gate

- [ ] 3D 是 lazy-loaded。
- [ ] camera 操作稳定。
- [ ] non-finite surface 不爆 mesh。
- [ ] unmount 不残留 RAF/listener。
- [ ] 2D 在无 WebGL 时仍可用。
