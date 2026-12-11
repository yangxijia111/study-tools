# Phase 1B：数学输入、专用键盘与状态管理

已完成数学输入、专用键盘与状态管理，对应 EPIC D、E、F。

## 用户可使用

- MathLive 真正的数学编辑器，分数、上下标、根号排版。
- 最多 20 条表达式，添加、选中、显示/隐藏、删除。
- 100ms 防抖校验，可恢复行内错误；错误状态保留最后合法语义和参数。
- 基础、代数、函数、微积分、常数五组键盘，支持折叠、标签页方向键和可访问名称。
- 模板通过 MathLive insert API 插入；平方与幂对整个选区加括号；分数、根式使用占位符。
- 参数自动发现、跨表达式共享、默认范围滑块调整。
- localStorage v1 快照，保存草稿、最后合法公式、显隐、参数及视口；恢复重新解析公式，不信任外部 AST。
- 损坏、未知版本、重复 ID、超限、非法参数数据被拒绝；存储读取/配额失败显示提示，不阻止编辑。

## 架构与文件

- src/app/lab/MathLabClient.tsx：客户端工作区组合。
- src/components/math-input：MathLive 封装、表达式行/列表、DOM registry。
- src/components/math-keyboard：模板模型、分组与键盘组件。
- src/components/parameters：参数面板。
- src/stores：Zustand vanilla 工厂、React Provider、selectors 和持久化适配器。
- public/mathlive/fonts：来自安装包的本地字体；LICENSE.txt 保留许可证。
- src/components/lab/LabShell.tsx、src/styles/globals.css：页面与响应式样式。
- src/stores/*.test.ts、MathKeyboard.test.tsx、tests/e2e/lab.spec.ts：回归测试。

Store 只保存领域数据和 actions。Mathfield DOM 留在组件 registry；第三方实例不进入快照。
MathLive 值由 DOM 即时维护，仅外部变化时同步，避免每次重绘重置光标。监听器、延迟任务与 registry 在卸载时清理。
初始化不在挂载前访问 menuItems，避免 Mathfield not mounted。
MathLive 内部依赖的 Compute Engine 与本平台数学服务版本不同；平台解析始终走 src/math/engine.ts，不调用编辑器的计算能力。

## 验证（2026-09-12）

- 单元/组件：8 个文件，98 项全部通过。
- 真实 Chrome：桌面/手机各 3 项，共 6 项通过。
- E2E 覆盖真实数学字段、虚拟键盘平方/分数、选中 x+1 后平方、多表达式、显隐、删除、参数、错误恢复、本地刷新恢复和横向溢出检查。
- 类型检查、lint、生产构建通过。
- 桌面和手机截图已检查。

## 当前边界

画布仍是占位，尚未绘制函数。显隐状态与最后合法语义已为绘图层准备好。
微积分、反三角函数、阶乘可排版输入，但数学服务尚未支持计算时显示错误，键盘已有提示。
参数范围高级设置、动画节流、完整移动端图形交互在 H/I 阶段处理。
当前快照仅接受 v1（无旧版本需要迁移）；未知版本明确拒绝。
下一步执行 EPIC G：JSXGraph adapter、函数采样、坐标视口、渐近线断线和资源清理。
