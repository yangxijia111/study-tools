# 16 — Accessibility & Internationalization

## 1. Accessibility baseline

目标：核心流程接近 WCAG 2.2 AA。

必须：
- 明确 focus ring；
- 语义 button/input；
- 触控目标约 44px；
- 文本与背景对比充足；
- 颜色之外有线型/标签/选中态；
- 错误通过文本和 ARIA 告知；
- prefers-reduced-motion 时关闭非必要动画。

## 2. 数学内容

利用 MathLive 可访问性能力；对自建数学读数提供可读文本，如：
- “x equals 2.5, y approximately 6.25”；
- 中文 locale 下提供中文 UI 文案，但公式变量保持原符号。

## 3. Keyboard

用户能通过键盘：
- 添加表达式；
- 聚焦/编辑；
- 显隐；
- 调整 Slider；
- 切换模式；
- reset viewport。

自定义 canvas 拖动操作必须有替代按钮/快捷操作。

## 4. i18n

初始支持 `zh-CN`，代码不硬编码所有 UI 字符串在组件中。预留 dictionary：

```text
i18n/
  zh-CN.ts
  en-US.ts
```

数学函数关键字内部保持 canonical，不因语言翻译改变 parser 语义。
