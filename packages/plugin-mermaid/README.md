# oaspress-plugin-mermaid

中文 | [English](#english)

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

## 选项

`mermaid()` 接受可选配置（均带运行时校验：类型不符 / 未知键在工厂调用期直接抛错，构建启动时定位）：

```ts
// oaspress.config.ts
import { mermaid } from 'oaspress-plugin-mermaid'

export default {
  // ...其余站点配置
  plugins: [
    mermaid({
      // mermaid 主题名（内置主题：default / neutral / dark / forest / base），
      // 透传 mermaid.initialize；缺省 'default'
      theme: 'forest',
      // 暗色跟随：缺省 true——站点切到暗色（html.dark）后以 dark 主题重渲染全部
      // 图表；设为 false 则固定使用 theme，不监听主题切换、不重渲染
      autoDark: false,
      // 追加到 SSR 占位 div class 的附加类名（空格分隔多个；只允许字母、数字、
      // 连字符、下划线与空白），便于站点 CSS 针对图表定制样式
      className: 'diagram-wide',
    }),
  ],
}
```

**选项如何到达客户端**：框架 `clientScripts` 契约是无参副作用 import，本插件把选项在构建期写进每个占位 div 的 data 属性——`data-mermaid-theme`（light 主题名）与 `data-mermaid-auto-dark`（`'false'` 时客户端固定主题、不挂载暗色重渲染监听）；客户端脚本启动时从首个占位 div 读取（全页占位出自同一插件实例）。该机制不引入全局变量、不产生临时文件，dev / build / SSR 缓存行为一致；占位 div 无这些属性时（旧版构建产物或手写 div）客户端按缺省值回退。

## English

[中文](#oaspress-plugin-mermaid) | English

The official oaspress Mermaid plugin: ` ```mermaid ` fences output an SSR placeholder at build time (readable source text without JS) and render on demand in the client (the mermaid engine is dynamically `import()`-ed into a split chunk, pages without diagrams make zero requests), diagrams re-render automatically under the dark theme, and the svg automatically gets an accessibility `<title>` injected (supports the fence-line `alt="alternative text"` convention).

### Usage

```sh
npm install oaspress-plugin-mermaid
```

```ts
// oaspress.config.ts
import { mermaid } from 'oaspress-plugin-mermaid'

export default {
  // ...rest of the site config
  plugins: [mermaid()],
}
```

From then on, just write ` ```mermaid ` fences in your pages — no page scripts, no manual configuration needed.

Tutorial (covering the alt convention, failure modes, and the dark-theme mechanism): <https://oaspress.dev/guide/diagrams-math>

### Options

`mermaid()` accepts optional configuration (all options are runtime-validated: wrong types or unknown keys throw at factory-call time, so misconfiguration is located at build startup):

```ts
// oaspress.config.ts
import { mermaid } from 'oaspress-plugin-mermaid'

export default {
  // ...rest of the site config
  plugins: [
    mermaid({
      // mermaid theme name (built-in themes: default / neutral / dark / forest / base),
      // passed through to mermaid.initialize; defaults to 'default'
      theme: 'forest',
      // Dark-mode following: defaults to true — when the site switches to dark
      // (html.dark), all diagrams re-render with the dark theme; set to false to
      // pin the theme, skip the theme-switch listener and never re-render
      autoDark: false,
      // Extra class names appended to the SSR placeholder div (space-separated;
      // letters, digits, hyphens, underscores and whitespace only), handy for
      // styling diagrams from site CSS
      className: 'diagram-wide',
    }),
  ],
}
```

**How options reach the client**: the framework's `clientScripts` contract is a parameterless side-effect import, so the plugin writes the options into every placeholder div at build time as data attributes — `data-mermaid-theme` (the light theme name) and `data-mermaid-auto-dark` (when `'false'`, the client pins the theme and never attaches the dark-mode re-render listener); the client script reads them from the first placeholder div at startup (all placeholders on a page come from the same plugin instance). This mechanism introduces no global variables, creates no temporary files, and behaves identically under dev, build and SSR caching; placeholder divs without these attributes (older build output or hand-written divs) fall back to the defaults on the client.
