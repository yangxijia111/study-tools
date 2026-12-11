# Phase 1A：领域模型与数学引擎

范围：领域模型与数学引擎，B-001～B-005、C-001～C-007。

## 已实现

- 统一 ID、表达式状态、可恢复错误、参数、函数对象、场景与视口模型。
- 视口有限值/范围验证和独立空场景工厂。
- 单一 Compute Engine 适配边界，精确锁定 0.128.4。
- LaTeX → 原始 MathJSON → 白名单规范化 → 符号分类 → 受控数值闭包。
- 多表达式参数取并集、同名共享、保留有效值和范围、移除未引用参数。
- 输入长度 2048、嵌套深度 64、MathJSON 节点 1000、工作区参数 12 的上限。
- 单变量数值函数返回有限实数或 null；不向外输出 NaN、Infinity、复数。

## 使用入口

```ts
import { parseExpression } from '@/math/parser';
import { compileNumericFunction } from '@/math/compiler';

const parsed = parseExpression(String.raw`a\sin(x)`);
if (parsed.ok) {
  const compiled = compileNumericFunction(parsed.value.mathJson);
  if (compiled.ok) {
    const first = compiled.value(Math.PI / 2, { a: 2 }); // 2
    const second = compiled.value(Math.PI / 2, { a: 3 }); // 3
  }
}
```

编译函数由应用层在合法表达式改变时建立。参数更新复用同一闭包，不调用解析器或编译器。编译结果不放进持久化领域模型。

## 数学语义

- 输入是 LaTeX：使用 `\sqrt{x}`、`\sin(x)`、`\ln(x)` 等。规格中 sqrt(x)/sin(x) 是函数类别的记法，不是本适配器的独立 ASCII 语法。明显的裸函数写法会提示使用数学键盘或 LaTeX，避免被误解为字母相乘。
- 接受 RHS 或单个 `y=RHS`，拒绝隐式方程、多重等号、积分等本阶段未支持运算。
- `ln` 为自然对数；无底数 `log` 为以 10 为底；支持显式底数且要求底数正且不为 1。
- 三角函数以弧度计算。`tan` 在 abs(cos(x)) <= 1e-14 的数值邻域返回 null。
- 反三角函数 `arcsin`、`arccos`、`arctan` 返回弧度；前两者在输入超出闭区间 [−1, 1] 时返回 null。支持 LaTeX `\arcsin(x)` 与 `\sin^{-1}(x)` 等记法，仅规范化这三种已支持的反函数，不开放任意函数调用。
- 普通幂使用 JavaScript 实数浮点幂；负底数的非整数幂返回 null。显式奇整数次 Root 支持负被开方数。0^0 视为不可绘制。
- 极端值溢出返回 null，极小值下溢遵循 IEEE 754。结果为数值近似，不宣称精确符号结果。
- 使用当前类型定义支持的 `form: 'raw'`，防止自动化简消除 x/x、0/x、(x²-1)/(x-1) 的定义域空洞。
- 不调用 eval、new Function 或引擎的 JavaScript 代码生成；按允许的运算符逐节点编译为闭包。

## 文件

- src/domain/{ids,expression,parameter,math-object,scene}.ts
- src/lib/{limits,result}.ts
- src/math/{engine,parser,validation,symbols,parameters,compiler}.ts
- src/math/{engine,parameters}.test.ts、src/domain/scene.test.ts
- package.json、pnpm-lock.yaml：新增数学引擎。
- eslint.config.mjs：排除已有浏览器测试生成的临时缓存。

## 阶段边界

尚未接入 MathLive、Zustand 或 JSXGraph。几何、微积分和 3D 对象按其实现阶段扩展领域联合类型，未提前实现。
本阶段验证奇点数值行为；渐近线两侧断线与自适应采样在 G-008 渲染阶段完成，不能仅依赖 null 采样点保证不连线。
参数历史恢复为可选能力，此版本只保留当前传入 previous 集合中的有效参数。
下阶段接入数学输入与状态管理；键盘 EPIC E 应在输入阶段一起安排。

## 验证结果（2026-09-11）

- pnpm peers check：无依赖兼容冲突。
- pnpm lint、pnpm typecheck、pnpm build：全部通过。
- pnpm test：5 个测试文件，89 项测试通过（包含已有 3 项）。
- PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e：桌面与手机 2 项通过，无页面错误和横向溢出。
- Vitest 仍提示未来 Vite 默认配置加载方式变更；当前配置可正常运行，此项未影响结果。
- 本次只修改当前工作目录，缓存使用项目内 .pnpm-store。

