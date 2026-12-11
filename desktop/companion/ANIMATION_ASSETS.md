# Agnes 后续动作素材接口

> 历史独立模式接口，当前工作台不使用此数据目录。现阶段仅工作台内显示；后续生成的动作应接入 `desktop/ui/assets/agnes/` 对应的工作台渲染器。当前状态见根目录 `PET_WORKBENCH_REPORT.md`。

当前完整桌面模式使用 `agnes-hd.png` 的高清静态图兜底，保留小手比例。未引入原项目的角色动画，也不会自动生图。

角色目录在当前程序的数据目录内：

- 源码：`Study_Tools/.study-tools-data/desktop-pet/characters/agnes/videos/`
- 便携版：`StudyTools-win-x64/.study-tools-data/desktop-pet/characters/agnes/videos/`

将生成的透明 WebM（或 GIF）放到这些分类子目录，退出桌宠后重新启动即可扫描：

```text
videos/
  idle.png                         # 当前高清静态兜底，保留即可
  idle/待机呼吸休闲.webm            # 首先补充待机动画
  click/轻轻点头.webm               # 点击互动，可放多个
  drag/被鼠标拖拽悬空反馈.webm      # 拖动反馈
  turn/东张西望.webm               # 转向
  move/小步移动.webm               # 移动（默认已关闭自主移动）
  random/安静发呆.webm             # 随机动作，可放多个
```

默认画布按 1254×1254 的 Agnes 静态原图设置。建议所有动作保持相同透明画布、角色尺寸、脚底位置和镜头距离；进入、退出姿态接近待机。透明 WebM 应实际包含 alpha 通道；黑色背景视频不会自动变透明。具体播放与分类沿用上游 `pet/library.py`、`pet/catalog.py`，支持角色清单与原生角色包。

优先补充 `idle`，再加 `click`、`drag`。动作不齐时不应添加空白占位视频。也可以在原项目的“桌宠设置”中调整播放速率与等待间隔。

动画只改变媒体内容，碎碎念、提醒、托盘、AI 对话等服务无需重新实现。工作台内原有分层桌宠和完整桌面模式各自独立；本目录针对完整桌面模式。
