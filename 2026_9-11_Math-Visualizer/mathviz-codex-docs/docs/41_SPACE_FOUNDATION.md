# Phase 4A：三维空间基础

2026-09-19。入口 /space，二维实验室顶部提供链接。

支持 z 向上的三维坐标系、xy 网格、原点到空间点 P 的向量；P 坐标滑块限制 ±10，显示向量长度。提供球面、水平平面、旋转抛物面、马鞍面四个参数化示例，以及线框开关。相机支持旋转、缩放、平移、重置、沿三轴观察。

Three.js 0.180.0 按需加载，实例归 SpaceAdapter 管理。静止时不运行连续动画循环，页面隐藏时跳过渲染。卸载清理 controls、observer、几何与材质、renderer。WebGL 不可用时显示提示，二维入口仍可用。

这是空间几何基础模块；任意三维公式输入、多空间对象构造、平面求交、切平面及梯度尚未实现。当前参数仅在页面内保存。球面半径 0.2～5；其他示例在 x/y ∈ [−4,4] 上按 48×48 网格采样。极端曲面参数可能需要缩放观察局部。

验证：模型单元测试、WebGL 不可用组件测试；桌面/手机 2 项 WebGL 浏览器流程通过；TypeScript、lint、生产构建通过。

参考：[OrbitControls](https://threejs.org/docs/pages/OrbitControls.html)、[WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html)。
