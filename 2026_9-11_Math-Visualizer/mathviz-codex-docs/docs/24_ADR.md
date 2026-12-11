# 24 — Architecture Decision Records

## ADR-001 — MathJSON 作为语义中间格式

**Status:** Accepted

### Context
LaTeX 擅长表示，但直接操作字符串难以可靠识别变量、求导、化简和编译。

### Decision
输入/输出使用 LaTeX；内部语义交换使用 MathJSON/Compute Engine abstraction。

### Consequence
引入 Compute Engine dependency，但数学能力更统一。

---

## ADR-002 — JSXGraph 做 2D，Three.js 做 3D

**Status:** Accepted

### Context
二维数学交互与三维场景渲染需求差异显著。

### Decision
不追求单一 renderer。JSXGraph 专注 2D；Three.js 专注 3D。

### Consequence
需要 domain-level scene 和两个 adapter。

---

## ADR-003 — Zustand 只保存可序列化业务状态

**Status:** Accepted

第三方实例由 component/adapter 生命周期管理。

---

## ADR-004 — MVP 仅显函数 y=f(x)

**Status:** Superseded by ADR-007（参数曲线已支持；隐式曲线、极坐标仍延后）

MVP 阶段仅支持显函数 y=f(x)，隐式曲线、参数曲线、极坐标延后，避免 parser/renderer 范围失控。

---

## ADR-005 — 输入错误保留最后合法图像

**Status:** Accepted

编辑中短暂无效是正常状态，不应造成整个画布闪烁或清空。

---

## ADR-006 — 3D 延迟加载

**Status:** Accepted

降低 2D 主流程初始 bundle 和启动成本。

---

## ADR-007 — 支持参数方程曲线 x=x(t), y=y(t)

**Status:** Accepted

### Context
教材大量曲线以参数方程给出（如 x=t²+1, y=4t−t²），仅支持 y=f(x) 无法覆盖。参数方程与显函数共享运算白名单、编译与采样基础设施，范围可控，因此提前引入（部分取代 ADR-004 的延后决策）。

### Decision
- 输入语法：`x=x(t), y=y(t)`，逗号分隔；可选第三个元素声明 t 范围（`0\le t\le 4`、单边 `t\ge a` 或 `t\in[a,b]`），缺省范围为 [-2π, 2π]。cases 环境因 Compute Engine raw 解析不可靠而不支持。
- 语义表示：MathJSON 增加受控结构 `["ParametricCurve", xNode, yNode]`，只由 parser 产生；表达式 kind 扩展为 `explicit-function | parametric-curve`。
- 符号规则：t 是自变量；右侧不允许出现 x、y；其余标识符仍按自由参数处理并计入参数上限。
- 渲染：新增 `parametric2d` 场景对象；采样按弦长误差自适应细分（x/y 双向像素容差），输出与显函数一致的分段点列，复用 JSXGraph 曲线段绘制与视口裁剪；显函数教学工具（导数/积分/泰勒等）不适用于参数曲线，保持停用。

### Consequence
parser/采样/渲染各层新增一条受控路径，显函数路径行为不变；隐式曲线与极坐标仍延后。
