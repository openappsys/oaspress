# oaspress-plugin-mermaid

oaspress 官方 Mermaid 插件：` ```mermaid ` 围栏构建期输出 SSR 占位（无 JS 显示可读源码文本），客户端按需渲染（mermaid 引擎动态 `import()` 拆 chunk、无图页面零请求），暗色主题自动重渲染，svg 自动注入无障碍 `<title>`（支持围栏行 `alt="替代文本"` 约定）。

## 用法

```sh
npm install oaspress-plugin-mermaid
```

```ts
// oaspress.config.ts
import { mermaid } from 'oaspress-plugin-mermaid'

export default {
  // ...其余站点配置
  plugins: [mermaid()],
}
```

之后页面里直接写 ` ```mermaid ` 围栏即可，无需页面脚本、无需手工配置。

教程（含 alt 约定、失败模式与暗色机制说明）：<https://oaspress.dev/guide/diagrams-math>
