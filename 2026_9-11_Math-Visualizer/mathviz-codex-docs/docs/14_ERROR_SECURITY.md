# 14 — Error Handling & Security

## 1. 错误层级

### Input error
语法错误、未知命令、空占位。

### Semantic error
不支持的方程形式、过多变量、超复杂表达式。

### Numeric error
定义域、溢出、复数结果、非有限值。

### Renderer error
第三方绘制异常。

### Platform error
WebGL 不可用、模块加载失败。

## 2. 用户体验

- 错误靠近发生位置；
- 保留最后合法图像；
- 不显示原始 stack trace；
- 开发模式可 console/report detail。

## 3. 禁止执行

- `eval(userString)`
- `new Function(userString)`
- 将用户表达式拼成 script
- 通过 user input 构造动态 import URL
- `dangerouslySetInnerHTML` 渲染未净化输入

## 4. Compute budget

防止恶意/意外复杂输入：
- expression length limit；
- AST node/depth limit；
- sampling limit；
- Taylor order limit；
- Riemann partitions limit；
- 3D grid resolution limit；
- 超时/取消策略。

## 5. CSP / headers

生产部署建议启用严格 CSP。若第三方库全部 npm bundle，不需要开放任意 CDN script-src。

## 6. Telemetry privacy

若后续记录表达式用于错误分析，必须视为用户内容；默认只记录错误 code、timing 和匿名结构信息，不上传完整表达式，除非明确设计并告知。
