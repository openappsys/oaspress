---
title: 页面编写
description: frontmatter、路由内链、内容容器、代码组、脚注、提示块、任务列表、Shiki 代码块语法与自定义 HTML 页面写法
---

# 页面编写

内容目录（`contentDir`）下的 `.md` 和 `.html` 文件都会成为站点页面。`.md` 文件经过构建期 Markdown 管线渲染并套用完整壳层；`.html` 文件作为自定义页面原样放入正文容器。

## Frontmatter

文件开头的 frontmatter 用**标准 YAML 解析**（支持字符串、数字、布尔、数组与嵌套对象；标题等多数字段写单行字符串即可，`head` / `hero` / `features` 等结构字段直接写 YAML 嵌套）。未知键忽略；字段类型不符时按白名单规则忽略或回退默认，不会导致构建失败：

```md
---
title: 快速开始
description: 安装与第一个站点
---
```

字段缺省时的回退链：

- 页面标题：`frontmatter.title` → 正文第一个 `# H1` 的纯文本 → 页面路由路径。
- 页面描述：`frontmatter.description` → 当前语言 `locales.*.description` → 顶层 `config.description` → 空字符串。

除 `title` / `description` 外还支持完整页面级元信息字段（详见[配置参考](/guide/configuration)「Frontmatter 页面元信息」）：

- `titleTemplate`：标题模板（页级优先于配置级；`false` 只显示页面标题，含 `%s` 替换页面标题）；
- `head`：本页额外 head 标签（script 仅首次直接打开该页时执行，SPA 换页不重复注入）；
- `prev` / `next`：上下页覆写（`false` 隐藏、字符串改链接、对象逐字段覆盖）；
- `outline`：右侧目录控制（`false` 隐藏、数字或 `[min, max]` 收录层级）；
- `sidebar: false` / `footer: false`：本页隐藏侧栏 / 页脚（SPA 换页自动恢复）；
- `layout: 'home'` + `hero` + `features`：首页布局（Hero 主标题为页面唯一 `<h1>`，正文无需再写一级标题）。

## Markdown 与站内链接

Markdown 由 `markdown-it` 渲染，默认开启 `html: true`（允许正文直接写 HTML 标签）
与 `linkify: true`（自动识别正文中的裸链接 URL），支持 GFM 表格与删除线等默认
语法；两个开关可用配置的 `markdown.options` 覆盖，插件与渲染规则可用
`markdown.config` 钩子扩展（见[配置参考](/guide/configuration)「markdown 管线扩展」）。

- **标题与目录**：h2 / h3 自动生成 id 并收集进右侧「本页目录」，标题末尾附带 `#` 锚点链接；h1 用于页面主标题，不进右侧目录。
- **Markdown 表格**：自动包裹一层 `div.docs-table-scroll`（`tabindex="0"`、带焦点环）横向滚动容器——窄屏宽表格在容器内左右滚动、不撑破页面宽度，键盘 Tab 聚焦后可用方向键滚动表格。
- **正文内链**：写 `[配置参考](/guide/configuration)` 即可，客户端路由会接管为 SPA 换页。
  - 路由 URL 不带 `.md` 后缀（`guide/configuration.md` 对应 `/guide/configuration`）。
  - **英文等非默认语言页面的正文内链不会自动补语言前缀**：在 `docs/en/guide/authoring.md` 里要链到英文配置页，请写 `[Configuration](/en/guide/configuration)`。
  - 若某个链接不想走 SPA 换页（强制浏览器整页加载），在 HTML `<a>` 标签上加 `data-no-router` 属性即可（模板路由的显式退出通道）。
- **正文图片预览**：普通 Markdown 图片（`![替代文字](/图片.png)`，图片放 `public/` 下）
  自动获得点击放大预览（`oas-image` 全屏浮层：缩放 / 旋转 / 翻转 / 下载，Esc / 遮罩关闭），
  自定义 HTML 页的正文 `<img>` 同样生效，无需任何配置。构建期 HTML 保持原生 `<img>`
  （无 JS 直接可见、首帧不空白），客户端按需加载组件后原位替换——组件不进首屏静态
  依赖图，无图页面零额外 JS 下载；
  **包在链接里的图片**（`[![说明](图)](链接)`）保持链接行为不启用预览，
  首页 hero 横幅图同样不接管。

## 内容容器

框架内置 8 种 `:::` 容器（7 种提示 / 折叠 + 代码组），由标准 markdown-it block
容器插件实现，渲染为 oas-ui 自定义元素（框架客户端运行时按 DOM 实际出现情况自动按需加载升级，无需手工注册）：

| 容器写法 | 渲染组件 | 外观 / 行为 |
| --- | --- | --- |
| `::: tip 标题` | `oas-alert type="info"` | 信息提示框（蓝色系 info） |
| `::: info 标题` | `oas-alert type="info"` | 与 `tip` 相同的 `info` 提示 |
| `::: success 标题` | `oas-alert type="success"` | 成功提示 |
| `::: warning 标题` | `oas-alert type="warning"` | 警告提示 |
| `::: danger 标题` | `oas-alert type="error"` | 危险 / 错误提示 |
| `::: error 标题` | `oas-alert type="error"` | 与 `danger` 相同的错误提示 |
| `::: details 标题` | `oas-collapsible` | 折叠面板，**初始为展开**（带 `default-open`），可点击标题收起；不写标题则不设 `header` |
| `::: code-group` | `oas-tabs` | 代码组：容器内的代码围栏渲染为可切换的代码面板（见下方「代码组」） |

::: tip 下面是真实渲染效果
容器内部支持 Markdown 列表、粗体、链接与代码段，也可以继续嵌套其它容器。
:::

::: warning 注意事项示例
比如某个发布前检查项需要在正式上线前复核一遍。
:::

语法规则与已知边界：

- 开标签 `::: 名称 可选标题`（至少 3 个冒号 + 空格 + 容器名，名称字母开头可含
  连字符）独占一行，闭标记为行首仅冒号的行（无名称无标题），**闭标记冒号数 ≥
  当前最内层开标记的冒号数**即闭合该最内层容器。
- **代码围栏内的 `:::` 属于代码内容，原样保留**——在代码块里展示容器语法时
  直接正常书写即可，无需转义或缩进。
- **嵌套按栈配对**：闭标记总是先闭合当前最内层容器，内层关闭后外层继续生效——
  内外层都写 3 个冒号（`:::`）即可直接嵌套，外层写更多冒号（`::::` 套 `:::`）
  也同样支持。容器内的列表、代码块与其他容器都走标准 markdown 解析。
- 未闭合容器在所属块结束 / 文末优雅闭合，不会吞掉后续文档；未识别的容器名
  （如 `::: unknown`）和孤立的 `:::` 按普通文本原样保留。

下面现场演示一组**嵌套容器**：

::: tip 外层容器
外层可以放列表：

- 第一项
- 第二项

::: danger 内层警告容器
内层 alert 与外层独立闭合，样式底色已做防叠加优化（内层使用不透明等效底色保持对比度达标）。
:::

回到外层容器继续阅读。
:::

## 代码组（`::: code-group`）

把多个代码围栏放进 `::: code-group` 容器，渲染为 `oas-tabs` 代码切换组：

````md
::: code-group
```bash [pnpm]
pnpm install
```
```bash [npm]
npm install
```
:::
````

::: code-group
```bash [pnpm]
pnpm install
```
```bash [npm]
npm install
```
:::

- 围栏 info 末尾的 `[标签]` 作为面板标签（剥离后不传给代码高亮，行高亮 / diff /
  行号等 meta 照常可用）；无标签的面板回退为规范化语言名（`sh` → `bash`）。
- 面板复用普通代码块的完整能力：Shiki 双主题高亮与复制按钮。
- 组内只渲染代码围栏，混入的其它内容会被忽略（请只在组内放围栏）。

## 脚注

`[^名称]` 引用 + `[^名称]: 内容` 定义，文末自动生成脚注列表（分隔线 + 编号
列表 + 返回锚点）；同一脚注可重复引用（caption 自动加 `:子序号`）：

```md
正文带脚注[^1]，也可以重复引用[^1]。

[^1]: 脚注内容。
```

正文带脚注[^live-footnote]，也可以再次引用同一脚注[^live-footnote]。

[^live-footnote]: 这是真实渲染的脚注内容：支持 **粗体** 与 [链接](/guide/configuration)，文末自动生成列表与返回锚点。

## GitHub 式提示块

blockquote 首行以 `[!TYPE]` 标记开头（大小写不敏感）时渲染为 `oas-alert`，
标记同行可接自定义标题；不匹配标记的普通引用保持原生 `<blockquote>`：

| 标记 | 渲染 | 默认标题 |
| --- | --- | --- |
| `> [!NOTE]` | `oas-alert type="info"` | Note |
| `> [!TIP]` | `oas-alert type="success"` | Tip |
| `> [!IMPORTANT]` | `oas-alert type="warning"` | Important |
| `> [!WARNING]` | `oas-alert type="warning"` | Warning |
| `> [!CAUTION]` | `oas-alert type="error"` | Caution |

```md
> [!NOTE] 自定义标题
> 正文支持 **粗体**、链接等 markdown，标记行本身不会出现在结果里。
```

> [!NOTE] 这是真实渲染效果
> 标记行之后的内容按普通 markdown 渲染。

## 任务列表

列表项以 `- [x]` / `- [ ]`（大小写 X 均可）开头时渲染为任务列表：checkbox 为
禁用态（`aria-label` 标注已完成 / 未完成，不进键盘 Tab 序），所在列表去圆点
对齐；普通列表不受影响：

```md
- [x] 已完成事项
- [ ] 待办事项
```

- [x] 已完成事项
- [ ] 待办事项

## 代码块与高亮

代码块在构建期由 Shiki 高亮为静态 HTML（浅色 `github-light`、深色 `github-dark` 双主题，跟随页面 `dark` 类切换），顶部条包含语言标签与「复制」按钮。前端**零高亮器脚本**。构建期还会逐个 token 校验对比度（目标 `5.6:1`，高于 WCAG AA 的 `4.5:1`），对低对比色自动加深或提亮。

常用语言别名会自动映射：`ts`→`typescript`、`js`/`mjs`/`cjs`→`javascript`、`sh`/`shell`/`zsh`→`bash`、`md`→`markdown`、`yml`→`yaml`、`txt`/`plain`/`plaintext`→`text`。未识别的语言会回退为纯文本代码块（仍保留行号与复制功能）。

行级增强支持两种写法，且可以组合：

| 语法（围栏 meta） | 行尾注释标记 | 效果 |
| --- | --- | --- |
| ```` ```ts {1,3-5} ```` | `// [!code highlight]` | 行高亮（支持逗号与区间混写） |
| ```` ```ts focus={2,4-5} ```` | `// [!code focus]` | 行聚焦（加底色标注，不降低其它行透明度） |
| ```` ```ts add={1} remove={3} ```` | `// [!code ++]` / `// [!code --]` | 按行号或标记标增 / 删（注释标记会被移除） |
| ```` ```ts diff ````（或语言名直接写 `diff`） | — | 行首 `+` / `-` 标增 / 删底色 |
| ```` ```ts line-numbers ```` | — | 显示行号（纯 CSS 计数器，横向滚动时行号列固定） |

行尾标记独占一行（去掉前导空格后与标记一致）时作用于下一行。下面是一组真实效果：

```ts {2} focus={5} line-numbers
export interface SiteMeta {
  title: string
  lang: string
  theme: 'light' | 'dark'
  nav?: string[] // [!code highlight]
  author?: string
}
const docsExampleUrl = 'https://oaspress.dev/guide/authoring?meta=line-numbers&stickyGutter=true&theme=github-dark&lang=zh-CN&highlight=2&focus=5#horizontal-scroll-check'
```

```diff
- 旧的配置项
+ 新的配置项
```

## 使用 oas-ui 组件

`.md` 支持原始 HTML（`html: true`），可以直接写 `<oas-button>` 等自定义元素：

```html
<oas-button type="primary">主要按钮</oas-button>
```

::: warning 组件加载机制，以及不能用全量入口
框架客户端运行时按 DOM 实际出现情况按需加载升级常用内容组件（`oas-button` /
`oas-alert` / `oas-collapsible` / `oas-tabs` / `oas-code` / `oas-dropdown` /
`oas-select` 等，SPA 换页后同样生效），正文里直接写标签即可。壳层组件
（`oas-app-bar` / `oas-sidenav` / `oas-anchor` / `oas-breadcrumb` / `oas-back-top` /
`oas-drawer` / `oas-command`）由运行时按场景加载，也无需手工注册。

使用清单之外的其他组件（如 `<oas-switch>`）时，可通过站点自定义 `assets/client.ts`
（可选）子路径引入：`import '@oas-ui/ui/basic/switch'`。任何情况下**禁止全量入口
`import '@oas-ui/ui'`**（构建门禁拒绝）。
:::

## 自定义 HTML 页面与页面级模块脚本

在 `contentDir` 下创建 `.html` 文件（如 `custom-page.html`），内容会**原样**放入页面的 `.docs-content`，不经过 Markdown 解析，套与 Markdown 页相同的壳层并参与侧栏高亮、上下页与 SPA 路由：

```html
---
title: 自定义页面
description: 原生 HTML 页面示例
---

<p>直接写原生 HTML、<code>&lt;style&gt;</code> 或内联 <code>&lt;script&gt;</code>。</p>
<script>
  // SPA 换入或 dev 内容热更新替换本页节点时会重新执行
</script>
```

自定义 HTML 页的规则：

- `title` 取 frontmatter `title`，其次取正文 `<title>` 标签文本，再退到路由；`description` 取 frontmatter `description` 后走全局回退链。
- **自定义 HTML 页不提取 h2 / h3 到右侧目录**（右侧目录为空），也不产出 `.md` 镜像、不进 `llms-full.txt`（但会进入 `sitemap.xml` 与 Pagefind 搜索索引）。

### 页面级模块脚本

除了内联 `<script>`，还可以在正文写带 `src` 的模块脚本标签引用 `contentDir` 内的 `.ts` / `.mts` / `.js` / `.mjs` 文件（采用内容根绝对路径，如 `/assets/scripts/counter.ts`）：

```html
<p><button id="my-btn" type="button">模块计数</button> <span id="my-count">0</span></p>
<script type="module" src="/assets/scripts/page-counter.ts"></script>
```

框架在构建期（dev 下由 Vite 直接服务模块）会：

1. 扫描渲染后正文中的 `<script ... src="...">`，只收集 **以 `/` 开头（非 `//`）、扩展名为 `.ts`/`.mts`/`.js`/`.mjs`、文件真实存在于 `contentDir` 内**（防目录穿越）的脚本；
2. 把它们与客户端入口（包内运行时或站点自定义 `assets/client.ts`）一起作为独立入口交给 Vite 打包，产出的脚本若有配套 CSS 会合并进该页 `<head>` 样式（与全局样式去重）；
3. 把页面中**真实 `<script>` 开标签内**的 `src` 改写为带 hash 的产物相对路径（保留原引号样式；代码围栏 / 行内代码的转义展示文本与 HTML 注释一律不动），未匹配上的绝对路径原样保留，交给浏览器自行报错。

运行行为补充：

- **入口去重**：同一脚本被多页引用只打包一次；
- **dev**：脚本由 Vite 直接服务（原生 ESM + 实时转译），页面 HTML 保留原始 `src` 即可；脚本变更由 Vite 模块图自动触发整页刷新；
- **SPA 复活**：换页后脚本随内容区重建执行——外链 module script 会带 `?oas-revive=N` 查询串绕过「模块顶层代码每 document 只执行一次」的浏览器缓存（classic 外链脚本本就每次插入都执行）。

::: tip 在正文里展示脚本标签源码的小细节
展示脚本标签写法无需任何转义技巧：fenced 代码块与行内代码会被转义，块级 HTML 里的转义写法（如 `<code>&lt;script src="/assets/scripts/x.ts"&gt;</code>`）与 HTML 注释都不会被构建期改写——只有真实 `<script>` 开标签内的 `src` 才会被替换为产物路径。
:::

页面脚本文件同样受「禁止全量导入 `'@oas-ui/ui'`」构建门禁约束（除非开启 `allowBarrelImport`）。在脚本里可按需 `import` 依赖；因为换页时脚本会随新页面节点重新执行，写内联脚本时建议用局部变量或 IIFE 封装，避免污染全局或重复绑定 document 级监听。

### md 内联 module script（构建期打包）

markdown 正文可以直接写 `<script type="module">` 代码块（可 `import` 依赖），无需为每个页面维护独立脚本文件——框架在管线之前抽取这些代码块，构建期经 Vite 打包为**外链 hash 产物**后回填（CSP `script-src 'self'` 兼容）：

````md
<p id="status">加载中</p>

<script type="module">
  import { fetchStatus } from '/assets/scripts/status.ts'
  document.querySelector('#status')!.textContent = await fetchStatus()
</script>
````

规则与口径：

- **import 说明符**：只用裸包名或 `/` 内容根绝对路径（与 Vite `root = contentDir` 同口径）；**相对路径不支持**（抽取代码无文件系统基准，构建期即报错）。
- **依赖门禁**：与页面脚本同一「禁止全量导入 `'@oas-ui/ui'`」门禁（`allowBarrelImport` 豁免同口径），报错定位页面路由。
- **抽取护栏**（与 markdown 渲染语义对拍，常驻测试锁定）：代码围栏 / 缩进代码 / 行内代码 / `<pre>` / HTML 注释 / frontmatter 内的出现一律不抽取；classic 内联 `<script>` 不碰；带 `src` 的 module script 不抽取（交上方页面脚本管线改写打包）；未闭合 / 闭标签落在代码区间内则整段原样放回。
- **三态语义一致**：build 产物为外链 hash 脚本 + 配套 CSS 并入该页 `<head>`；dev 落 `node_modules/.oaspress-inline` 真实文件走 Vite 全管线（TS 变换 / import 分析 / 热更），URL 带 `?v=` 内容指纹防旧缓存；SPA 换页重执行由 `?oas-revive` 查询串承载，与页面脚本同机制。
- **错误页同口径**：内容根 `500.md` 里的内联 module script 同样过抽取 / 门禁 / 打包管线。

下一步：[构建与部署](/guide/deployment)。
