# 第三方代码与素材说明

本文件说明此公开源码快照的来源和许可边界。根目录统一许可证尚未选定，公开可见不等于对整个工作台授予使用、修改或再分发许可。已附许可证的子模块、第三方代码与字体继续遵循各自条款。

## 学习模块

五个模块各自保留 MIT 许可证：

- [AlgoPlayground](2026_9-21_AlgoPlayground/LICENSE)
- [C-Visualizer](2026_9-21_C-Visualizer/LICENSE)
- [CuinCodeBench](2026_9-21_CuinCodeBench/LICENSE)
- [CuinCStructLab](2026_9-21_CuinCStructLab/LICENSE)
- [MathViz](2026_9-11_Math-Visualizer/mathviz-codex-docs/LICENSE)

这些许可证只适用于对应许可范围，不能替代其他代码、依赖、素材和学习内容的授权。

## 桌宠渲染参考

作者：**YunYueSama**  
仓库：https://github.com/YunYueSama/codex-deepseek-pet  
参考版本：`7661c8b304c5400701f91da01b1a643a207331de`

初版参考并改编了经过时间的动作采样、帧预载、60 FPS 画布渲染与拖拽阻尼思路。`desktop/ui/pet-flow.js`、`scripts/build-agnes-flow.py` 包含其双向运动场插值渲染器与分析脚本的改编。保留的通用算法和历史渲染代码不包含上游鲸鱼角色素材。

原项目使用“大肥鱼项目署名许可 1.0”，并非 MIT。完整版权声明与许可保留在 [codex-deepseek-pet.LICENSE.txt](desktop/ui/vendor/codex-deepseek-pet.LICENSE.txt)。本工作台的改动不代表原作者或 DeepSeek 官方认可。

[VPet](https://github.com/LorisYounger/VPet) 的参考版本为 `37989091954f020f294b6a2137632186b2bc22c6`。本项目参考了开始／循环／结束阶段、摸头、提起与恢复状态设计，使用独立 Electron 状态机与 Canvas2D 实现，没有复制 WPF 源码或分发 VPet 角色动画。VPet 代码采用 Apache-2.0，角色动画另有条款。

## 公开版图形与学习示例

公开版的桌宠、壁纸与开屏使用本次编写的几何图形和动画。它们替代了私人版本中未核实公开分发权的角色、壁纸、开屏视频、贴图、音效和派生轮廓；原始媒体和视频制作工程不包含在此快照中。

英语选文、摘录、中文译文、小游戏词表与教材配套题使用小型原创示例，供演示阅读、导入、练习与复习流程。原 Tim 老师版词表、名句译文和教材题包不包含在公开快照中。政治模块以来源链接和学习概述提供学习流程，不附完整教材。示例和几何图形没有另行选定独立开放许可证，其授权范围仍受对应目录和根许可状态约束。

个人学习库、PDF、教材全文、转录、页图、笔记、模型凭据、聊天记录及私人发行包均不随源码提供。自行导入的内容应由使用者确认相应权利。来源链接与加工记录本身不构成再分发授权。

## 对话与随心记 Markdown

- **marked 18.0.13**：MIT，[完整许可](desktop/ui/vendor/marked.LICENSE)。
- **DOMPurify 3.4.15**：Apache-2.0 或 MPL-2.0 双许可，[完整许可](desktop/ui/vendor/dompurify.LICENSE)。渲染模型或导入的 Markdown 前进行净化。
- 随心记使用同版本本地资源，副本和许可证位于 `2026_10-24_QuickNotes/vendor/`。编辑、双栏和预览交互按原生页面实现，没有引入参考界面的 Tauri、React、CodeMirror 或 unified 代码。

## 模型、会话与记忆交互参考

供应商分栏、模型编辑、聊天选择器、推理滑条及上下文圆圈参考 [zai-org/ZCode](https://github.com/zai-org/ZCode)，核对提交 `3c5b227649371507ddc4eb46ac5133afe6db1cab`。本项目使用原生 DOM、Electron IPC 和本机加密存储独立适配，没有引入其账户、付费套餐或远程运行服务。

ZCode 采用 Apache-2.0。原许可与声明保存在 [ZCode.LICENSE.txt](desktop/ui/vendor/ZCode.LICENSE.txt) 和 [ZCode.NOTICE.md](desktop/ui/vendor/ZCode.NOTICE.md)。

会话恢复、独立持久化和记忆开关还参考了 [ZCode 会话文档](https://github.com/zai-org/ZCode/blob/main/apps/zcode-cli/docs/usage/06-sessions.md)、[指令与记忆文档](https://github.com/zai-org/ZCode/blob/main/apps/zcode-cli/docs/usage/11-memory.md)及 [DeepSeek Harness 会话设计](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/core/session/README.md)。多供应商连接参考 [ZCode 配置文档](https://github.com/zai-org/ZCode/blob/main/apps/zcode-cli/docs/usage/03-config.md)，DeepSeek 参数依据其官方 API 文档。会话、性格和 Markdown 记忆存储为独立实现。

## 数学公式组件与字体

数学模块使用 MathLive 0.110.0，其 MIT 许可保留在 [LICENSE.txt](2026_9-11_Math-Visualizer/mathviz-codex-docs/public/mathlive/LICENSE.txt)。

`fonts/` 中的 20 个 KaTeX WOFF2 字体采用 SIL Open Font License 1.1。Design Science／Khan Academy 版权、12 个保留字体名称和完整 OFL 正文保存在 [fonts/OFL.txt](2026_9-11_Math-Visualizer/mathviz-codex-docs/public/mathlive/fonts/OFL.txt)。字体二进制未修改，分发时应保留声明，并遵守修改字体的保留名称等条件。MathLive 的 MIT 许可不能代替字体 OFL。

## 可选便携工具链

此源码仓库不附工具链二进制。启用工具链的 Windows x64 打包脚本使用 MinGW-W64-builds `16.2.0-rt_v14-rev1`，包含 GCC/G++ 16.2.0、GDB 17.2 和 Python 3.14.6。许可证、源代码下载地址、补丁名与构建参数需随实际发行物保存在 `resources/app/toolchains/native-c/licenses/` 和 `build-info.txt`。

[二进制发行记录](https://github.com/niXman/mingw-builds-binaries/releases/tag/16.2.0-rt_v14-rev1) · [构建配方和补丁](https://github.com/niXman/mingw-builds)

可选 clangd 23.1.0 Windows 发行版采用 Apache-2.0 with LLVM Exceptions，另含第三方声明。打包脚本保留其 `LICENSE.TXT` 到 `resources/app/toolchains/native-c/licenses/clangd/LICENSE.TXT` 并记录来源。clangd 提供补全和诊断，不替代编译器。[官方发行记录](https://github.com/clangd/clangd/releases/tag/23.1.0)

源码公开不代表已完成 GCC/GDB 对应源码供应、Python、Electron/Chromium、全部传递依赖及工具链二进制的发行合规检查。二进制 Release 应根据实际内容另行审核和制作，不能使用私人包。

## 开屏交互参考

启动显示、跳过、柔和显影和退出清理设计参考 [NativeDog1/dsh-boot-animation](https://github.com/NativeDog1/dsh-boot-animation)，其采用 BSD-3-Clause，版权归 dsh-boot-animation contributors。本项目使用独立 Electron 宿主和前端实现。公开版使用本地几何动画，不包含私人版本的原视频、原声或视频制作工程。

## 历史独立桌面陪伴适配

当前工作台不启动 Python／Qt。碎碎念由 `desktop/pet-self-talk.cjs` 在 Electron 中提供本地台词和调度。

保留的 `desktop/companion/` 是历史适配层，曾接入 [MerZlin/dsh-pet-indesktop](https://github.com/MerZlin/dsh-pet-indesktop)，参考提交 `34d810b1eadd98d00e7cb9b3b51428a45b5bf03e`。该上游采用 MIT，Copyright (c) 2026 Merzlin；此公开快照不包含其检出目录、原角色媒体或自带 Qt 运行时。历史适配层内保留的许可证不能代替未来实际 Qt／PySide6 发行物的义务；[Qt for Python 源码与构建信息](https://code.qt.io/cgit/pyside/pyside-setup.git/)。
