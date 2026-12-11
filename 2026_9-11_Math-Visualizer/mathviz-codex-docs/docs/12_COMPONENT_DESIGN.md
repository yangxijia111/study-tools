# 12 — Component Design

## 1. 主要组件

### `MathLabClient`
组合页面，不做数学运算。

### `ExpressionPanel`
负责列表、添加、删除、选中。

### `ExpressionRow`
负责单行 MathLive 交互和错误显示。

### `MathKeyboard`
负责键盘布局、tab、向 active MathField 发 command。

### `Graph2D`
只负责容器和 Renderer2D 生命周期。

### `ParameterPanel`
从 selector 获取参数并渲染 Slider。

### lesson panels
只控制教学状态；画面由 renderer 读取 domain state。

## 2. Active MathField

需要集中管理当前 active expression ID，但不把 DOM ref 放 store。可使用 Context/registry：

```ts
interface MathFieldRegistry {
  focus(id: ExpressionId): void;
  execute(id: ExpressionId, command: unknown): void;
}
```

## 3. Controlled vs uncontrolled

MathLive 输入避免每个 keystroke 发生破坏光标的受控重设。推荐：
- MathLive DOM 维护即时编辑状态；
- input event 写 store draft；
- 外部切换 expression 时谨慎同步 value；
- 避免 React render 每次重新设置整个 mathfield value。

## 4. Error boundary

- 画布区域一个 Error Boundary；
- 3D 区域单独 Error Boundary；
- MathField 错误不导致整个 lab 消失。

## 5. Loading

第三方 heavy modules dynamic import 时显示小型 skeleton/status，不阻塞表达式列表可操作。
