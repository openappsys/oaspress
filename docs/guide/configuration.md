---
title: 配置参考
description: DocsConfig 全部字段的类型、默认值与行为说明，含骨架、间距、多语言、SEO 与构建门禁
---

# 配置参考

站点配置文件默认名为 `oaspress.config.ts`，通过 `default` 导出配置对象（类型为 `DocsConfig`）。`loadConfig` 在运行时补齐默认值并校验关键字段：`sidebar` 必须是数组（缺失会抛错），`title` 缺省为 `'文档站'`，`lang` 缺省为 `'zh-CN'`，`contentDir` 缺省为 `'.'`，`outDir` 缺省为 `'dist'`。

dev 模式下修改配置文件（或其 import 的本地文件）会自动重载并在同一进程内关闭旧 server、按新配置重建 server 并刷新浏览器页面（侧栏、导航、外观、间距、`contentDir`、`host` 等均自动生效，CLI `--host` 优先于配置 `host`）；配置写坏时保留当前 server 不重启、仅终端告警，修好后自动恢复。

## 全字段速查

下表覆盖 `DocsConfig` 的全部 38 个字段。标注「站点级」的字段不按语言分别覆写（在配置对象顶层设置一次即对所有语言生效）。

| 字段 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `title` | `string` | `'文档站'` | 站点标题，用于顶栏品牌与页面 `<title>` 后缀 |
| `description` | `string` | — | 全局默认描述；页面无 frontmatter `description` 时回退使用 |
| `lang` | `string` | `'zh-CN'` | 默认语言 `html lang`；多语言 root 未单独设 `lang` 时也用它 |
| `dir` | `'ltr' \| 'rtl'` | 按 `lang` 推导 | 默认文字方向；RTL 语言主标签自动推导 `rtl`，非法值按未配置处理 |
| `nav` | `NavItem[]` | — | 顶部导航，支持单链接与一层分组下拉 |
| `sidebar` | `SidebarGroup[]` | 必填 | 左侧分组导航；同时决定上下页顺序与 llms 分组 |
| `shellLayout` | `'topbar' \| 'sidebar-first'` | `'topbar'` | 页面骨架（站点级）；非法值回退 `'topbar'` |
| `sidebarTreeLines` | `boolean` | `false` | 侧栏分组竖向连接线（站点级）；仅 `true` 开启 |
| `spacing` | `DocsSpacing` | 各骨架默认几何 | 6 个边距与列宽键（站点级），非法长度忽略并告警 |
| `langSwitch` | `'dropdown' \| 'icon'` | `'dropdown'` | 语言切换控件外观（站点级）；仅多语言站点渲染 |
| `themeSwitch` | `'dropdown' \| 'icon'` | `'dropdown'` | 主题模式控件外观（站点级） |
| `switchTrigger` | `'click' \| 'hover'` | `'click'` | `'icon'` 外观下拉的展开方式（站点级）；非法回退 `'click'` |
| `footer` | `string \| FooterConfig` | — | 可选页脚；未配置则不渲染，字符串等价于 `{ text }`；单页可用 frontmatter `footer: false` 隐藏 |
| `locales` | `Record<string, LocaleOption>` | — | 多语言配置；显式含 `root` 键才启用多语言 |
| `contentDir` | `string` | `'.'` | 内容目录，相对配置文件所在目录 |
| `outDir` | `string` | `'dist'` | 输出目录，相对配置文件所在目录 |
| `host` | `string` | `'127.0.0.1'`（显式 `'localhost'` 同样归一） | dev / preview / serve 监听地址（缺省仅本机回环）；CLI `--host` 优先 |
| `siteUrl` | `string` | — | 站点规范根 URL（末尾斜杠自动去除）。只写协议 + 域名根，部署路径前缀由 `base` 表达（两者不重复写路径） |
| `base` | `string` | — | 子路径部署前缀（站点级），如 `'/oaspress/'`；缺省为根路径部署。写法自动归一（带 / 不带首尾斜杠等价）；只接受站内路径前缀，完整 URL、`.` / `..` 段、反斜杠、控制字符、`?` / `#` 配置期报错。详见下方「子路径部署 `base`」 |
| `llms` | `boolean \| LlmsOptions` | `true` | 是否产出 llms 文件与每页 `.md` 镜像；`false` 全关 |
| `author` | `string` | — | 作者名，写入页面 JSON-LD 的 `author` |
| `search` | `boolean` | `true` | Pagefind 站内搜索开关；`false` 跳过索引并隐藏入口 |
| `flatHtml` | `boolean` | `false` | 扁平 HTML 产物开关（站点级）：开启后 `build` 为每个路由在目录式 `index.html` 之外**额外**写一份 `<route>.html` 物理文件（内容与目录式逐字节一致；根路由 `/` 本就是 `index.html`、`404.html` 天然扁平，均不重复写）；默认关闭，产物布局一字不变 |
| `allowBarrelImport` | `boolean` | `false` | 是否允许客户端脚本全量导入 `'@oas-ui/ui'`（站点级） |
| `favicon` | `string` | — | 站点图标地址，写入 `<link rel="icon">` |
| `logo` | `string` | — | 品牌图标（站点级），品牌区升级为「图标 + 站点标题」（两种骨架均生效）；地址自动带 base 前缀，`alt=""` 由旁侧品牌文字提供可读名 |
| `version` | `string \| { text, href? }` | — | 顶栏版本徽标；空字符串或空 `text` 视为未配置 |
| `ogImage` | `string` | — | 社交分享图，写入 `og:image` 与 `twitter:image` |
| `titleTemplate` | `string \| false` | — | 全局标题模板；`false` / `''` 只显示页面标题，含 `%s` 替换页面标题，不含 `%s` 为完整标题（站点级）。页级 frontmatter `titleTemplate` 优先 |
| `head` | `HeadTag[]` | — | 全局额外 head 标签（站点级），元组 `[tag, attrs?, content?]`；tag 限 meta / link / style / script。script 仅页面首次直接加载时执行一次，SPA 换页不重复注入 |
| `socialLinks` | `SocialLink[]` | — | 顶栏社交链接（站点级）：`{ icon?, text, link, label? }`；icon 命中 github / gitlab / x / discord 渲染内置图标，缺省渲染文字；一律新窗口。≤768px 窄屏顶栏默认隐藏社交链接避免拥挤（站点样式可覆写恢复显示） |
| `editLink` | `EditLinkConfig` | — | 「编辑此页」链接（站点级）：`{ pattern, text? }`；`:path` / `{path}` 占位替换为相对配置目录的源文件路径 |
| `lastUpdated` | `boolean` | `false` | 显示「最后更新」时间（源文件 git 最后提交时间）；非 git 环境静默不显示 |
| `ignoreDeadLinks` | `boolean \| string[]` | `false` | 构建期内部死链检查（默认开启，死链让 `build` 失败并逐条列出源页 / 链接 / 原因）；`true` 完全跳过；字符串数组为豁免名单（精确匹配完整 href 或路径部分，尾部 `*` 为前缀匹配，如 `'/archive/*'`） |
| `markdown` | `{ options?, config? }` | — | markdown 管线扩展（站点级）：`options.html` / `options.linkify` 覆盖底层 markdown-it 基础开关（缺省均为 `true`）；`config(md)` 钩子注册自定义 markdown-it 插件或覆写渲染规则（在框架全部内置规则之后执行）。dev 下修改 `config` 函数体保存自动重建重载生效，见下方「markdown 管线扩展」 |
| `plugins` | `OaspressPlugin[]` | — | 站点插件数组（唯一扩展契约，站点级，按数组顺序串行执行）：生命周期钩子 `transformHead` / `transformHtml` 在 build 与 dev 全链路一致生效，`buildEnd` 仅 `oaspress build` 死链检查通过后执行一次（dev 不触发）；内容能力钩子 `markdownIt` / `clientScripts` / `head` / `pageHead(env)` / `publicAssets` 同一数组接入。钩子抛错使构建失败且错误信息定位到插件名与原因；dev 下修改插件函数体保存自动热重载。见下方「插件与生命周期钩子」 |
| `versions` | `VersionsConfig` | — | 多版本文档（站点级）：本地版本 `{ label, prefix, dir, sidebar? }` 或外链 `{ label, href }`（`dir` 与 `href` 二选一）。顶栏版本徽标升级为版本切换下拉；版本前缀在语言前缀之后（`/v0.1/...`、`/en/v0.1/...`）；未配置时保持原 `version` 徽标行为不变。见下方「多版本文档（versions）」 |
| `blog` | `BlogConfig` | — | 内置博客体系（站点级）：`blog: {}` 即开启——`posts` 目录约定的文章 / 列表分页 / 标签归档 / RSS 2.0。字段：`dir`（posts 目录名，缺省 `'posts'`）、`postsPerPage`（缺省 10）、`rss`（缺省 `true`；需配置 `siteUrl`，缺省跳过并告警）、`rssLimit`（缺省 20）。多语言每 locale 独立 `<locale>/<dir>/` 正交。frontmatter：`date` 必填（ISO 日期，缺失构建报错定位文件）、`draft`（build / serve 全链排除；dev 渲染 + 徽标 + noindex）、`tags`（字符串数组，去重保序）、`slug`（覆写整段页面路由）。详见 [/guide/blog](/guide/blog) |

## 扩展机制怎么选：`markdown.config` / `plugins`

oaspress 的扩展通道职责互不重叠、可同时使用：

| 我想…… | 用哪个 | 形态 |
| --- | --- | --- |
| 挂 markdown-it 生态的现成插件（新增语法、改渲染规则） | `markdown.config(md)` | 配置内钩子，站点自管 |
| 一行接入内容能力或生命周期扩展（图表、公式、head / HTML / 构建收尾） | `plugins: [...]` | npm 包导出的契约对象或站点内联对象（`OaspressPlugin`），同一数组混排 |

两者关系：`plugins` 是**唯一**扩展契约——内容能力钩子（`markdownIt` / `clientScripts` / `head` / `pageHead(env)` / `publicAssets`）与生命周期钩子（`transformHead` / `transformHtml` / `buildEnd`）走同一数组，npm 包与内联对象均可；`markdown.config` 是更低层的 markdown-it 直改通道，适合只动 markdown 渲染的轻场景。head 注入次序：配置级 `head` → 插件静态 `head` → 插件按需 `pageHead` → `transformHead` → 页级 frontmatter `head`。官方插件见[图表与数学公式](/guide/diagrams-math)。

## markdown 管线扩展

`markdown` 配置自定义框架的 markdown 渲染管线：

```ts
markdown: {
  // 基础开关（缺省均为 true；与历史行为一致）
  options: {
    html: true,    // 允许正文直接写 HTML 标签
    linkify: true, // 自动识别正文中的裸链接 URL
  },
  // 自定义 markdown-it 钩子：拿到管线内部的 markdown-it 实例
  config(md) {
    md.use(myPlugin)                         // 注册自定义插件
    md.renderer.rules.heading_open = (tokens, idx, options, env, self) => {
      // 覆写内置渲染规则（在本钩子内覆写才不会被内置规则覆盖）
      return self.renderToken(tokens, idx, options)
    }
  },
}
```

- `config(md)` 在框架全部内置规则（表格滚动容器、标题锚点、`:::` 容器、代码组、
  脚注、GitHub 式提示块、任务列表、代码块高亮渲染器）挂载完成后、首次渲染前
  调用一次——用户覆写与扩展排在最后生效。
- **dev 下修改 `config` 函数体保存会自动触发重建重载**：函数型配置不走
  JSON 相等的去重判断，只改函数体也一定生效（build / preview 产物需重新 build）。
- `options` 逐键布尔清洗：非 boolean 值忽略；整体不是对象时忽略并保持默认。

## 插件与生命周期钩子（`plugins`）

`plugins` 数组给站点挂生命周期插件，**按数组顺序串行执行**；三个钩子全部可选，
插件就是一个带可选 `name` 与钩子函数的普通对象：

```ts
import type { DocsConfig, OaspressPlugin } from 'oaspress'

const analytics: OaspressPlugin = {
  name: 'analytics', // 报错定位用；缺省报错用 plugin-<序号> 占位（序号从 0 开始）
  // 返回追加到 <head> 的标签（可 async）；渲染在配置级 head 之后、页级 frontmatter head 之前
  transformHead(ctx) {
    return [
      ['meta', { name: 'site-verify', content: 'verify-token' }],
      // script 仅页面首次直接加载时执行一次，SPA 换页不重复注入、不重复执行
      ['script', { defer: '' }, '/* 全局统计 */'],
    ]
  },
}

const banner: OaspressPlugin = {
  name: 'banner',
  // 接收完整 HTML 返回新 HTML（可 async；返回非字符串视为不变更）
  transformHtml(html, ctx) {
    // ctx.route：正常页是页面规范路由（如 /guide/a），404 页固定 '/404'
    const notice = `<div class="site-banner">维护公告</div>`
    return html.replace('</main>', `${notice}\n</main>`)
  },
}

const feed: OaspressPlugin = {
  name: 'feed',
  // 仅 oaspress build 全部产物落盘且死链检查通过后执行一次（dev 不触发）
  async buildEnd(ctx) {
    const { writeFile } = await import('node:fs/promises')
    const { join } = await import('node:path')
    await writeFile(
      join(ctx.outDir, 'feed.json'),
      JSON.stringify({ pages: ctx.routes, count: ctx.pageCount }),
      'utf8',
    )
  },
}

export default {
  // ...
  plugins: [analytics, banner, feed],
} satisfies DocsConfig
```

行为要点：

- **执行时机**：`transformHead` / `transformHtml` 在 build 与 dev 全链路一致生效
  （每页渲染时逐页执行）；`buildEnd` 仅 `oaspress build` 末尾、全部产物落盘且
  死链检查**通过后**执行一次（dev 不触发），`ctx` 含 `config` / `configDir` /
  `outDir` / `pageCount`（不含 404 的页数）/ `routes`（全部正常页路由）。
- **串行可组合**：`transformHtml` 按数组顺序执行，后一个插件拿到的是前一个改写
  后的 HTML（可依赖前序插件插入的占位符继续替换）。
- **head 白名单清洗**：`transformHead` 返回值与配置级 `head` 同一套清洗规则
  （tag 限 meta / link / style / script + 属性名白名单 + script 防闭合转义），
  非法标签静默丢弃。
- **死链检查覆盖插件注入的链接**：build 下 `transformHtml` 发生在写文件与死链
  检查之前——插件往正文注入的内部 `<a>` 链接同样被默认死链检查校验，注入坏链
  会让构建失败。
- **错误定位**：某个钩子抛错 → 构建失败（exit 1），错误信息含插件名与原始原因
  （如 `插件 bad-plugin 的 transformHtml 执行失败：boom`，原始错误经 `cause` 保留）。
- **dev 热重载**：dev 下修改插件函数体保存会自动触发热重载（函数型配置不走
  JSON 相等的去重判断），无需重启；`buildEnd` 仅 build 触发。
- **SPA 同步边界**：插件注入的非 script head 标签带同步标记，SPA 换页自动同步；
  script 仅首次直接加载执行一次。`transformHtml` 注入的节点建议放进 `<head>` 或
  `main.docs-content` 内部（换页同步范围，如上例插在 `</main>` 之前），body 壳
  骨架之外的常驻节点不在同步范围内，仅整页直载一致。
- **归一规则**：非数组忽略；数组项须为普通对象，白名单浅构造（钩子函数与
  `head` / `clientScripts` / `publicAssets` 数据引用原样保留）；既无 `name`
  也无任何钩子或能力字段的空插件跳过。内容能力字段非法（`clientScripts` /
  `publicAssets` 形态错误）配置加载期抛错并带序号与插件名定位。
- **与 `markdown.config` 的分工**：markdown-it 插件 / 渲染规则覆写（改 markdown
  源 → 正文 HTML 的管线）走 `markdown.config(md)`；产出 HTML / head / 构建收尾
  与内容能力（客户端脚本、静态资产等）的扩展走 `plugins`。两者可并存。

## Frontmatter 页面元信息

每个页面的头部 `---` 块用**标准 YAML** 解析（支持嵌套配置、类型标注、本地 import 的配置同样写法）；未知键忽略，字段类型不符时按下方规则忽略或回退默认（不会导致构建失败）。markdown 页与自定义 `.html` 页支持同一套字段。

| 字段 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `title` | `string` | 首个 h1 → 路由 | 页面标题（`<title>` 与 og:title） |
| `description` | `string` | 站点描述 | 页面描述（meta 与 og:description） |
| `titleTemplate` | `string \| false` | 配置级 `titleTemplate` → 默认拼接 | `false` / `''` 只显示页面标题；含 `%s` 替换页面标题；不含 `%s` 为完整标题。页级优先于配置级 |
| `head` | `HeadTag[]` | — | 本页额外 head 标签（排在站点级之后）。`script` 仅首次直接打开该页时执行一次；SPA 换页只同步 meta / link / style 等非 script 标签，**不重复注入任何 script**（防统计脚本重复执行） |
| `prev` / `next` | `false \| string \| { text?, link? }` | 按侧栏顺序推导 | 上下页覆写：`false` 隐藏该方向；字符串 = 该方向的**链接地址**（默认文案保留，原方向无页面时同时作为文案）；对象逐字段覆盖 |
| `outline` | `boolean \| number \| [number, number]` | `true` | 右侧目录：`false` 隐藏；数字只收录该层级；`[min, max]` 收录层级闭区间；过滤后为空同样隐藏 |
| `sidebar` | `boolean` | `true` | `false` 隐藏本页左侧栏（仅本页生效，SPA 换页自动恢复） |
| `footer` | `boolean` | `true` | `false` 隐藏本页页脚（仅本页生效，SPA 换页自动恢复） |
| `layout` | `'doc' \| 'home'` | `'doc'` | `'home'` 首页布局：隐藏面包屑 / 上下页 / 目录，渲染 `hero` 与 `features` |
| `hero` | `HeroConfig` | — | Hero 区：`name`（品牌小标题）、`text`（主标题，页面唯一 `<h1>`，缺省回退 name → 页面标题）、`tagline`（副标题）、`image`（配图）、`actions`（`{ text, link, theme? }` 按钮组，theme 缺省 brand / alt 次级） |
| `features` | `FeatureItem[]` | — | 特性卡片：`{ title（必填）, details?, icon?, link?, linkText? }`；带 `link` 的卡片整卡可点击 |
| `date` | `string` | — | 文章发布日期（仅博客文章页）：ISO 日期（`YYYY-MM-DD`）；必填，缺失构建报错定位文件 |
| `draft` | `boolean` | `false` | 草稿（仅博客文章页）：`true` 时 build / serve 全链排除（页面 / 列表 / feed / sitemap / llms 均不产出）；dev 渲染 + 草稿徽标 + noindex |
| `tags` | `string[]` | `[]` | 标签（仅博客文章页）：去重保序；每个标签生成 `/{dir}/tags/{tag}` 归档页（Unicode 标签百分号编码） |
| `slug` | `string` | 文件路径推导 | 路由覆写（仅博客文章页）：整段折算为 `/{dir}/{slug}` 页面路由（扁平落在目录根），渲染 / 产物 / 路由表同源 |

示例（首页 + 自定义页组合）：

```md
---
layout: home
hero:
  name: 我的文档站
  text: 一站式内容站框架
  tagline: 写 markdown，得到带完整壳层的静态站点
  actions:
    - text: 快速开始
      link: /guide/getting-started
    - text: 了解更多
      link: /guide/usage
      theme: alt
features:
  - title: 极简书写
    icon: ⚡
    details: 只写 markdown，其余全部由框架负责
    link: /guide/getting-started
---
```

```md
---
title: 使用指南
titleTemplate: false
prev: '/'
next:
  text: 下一章
  link: /guide/next
outline: [2, 3]
head:
  - - meta
    - name: keywords
      content: 指南
---
```

## 导航与侧栏

### 顶栏导航 `nav` 与页脚 `footer`

`NavItem` 的 `link` 与 `items` 二选一：给非空 `items` 时渲染为一层分组下拉（`oas-dropdown`），`link` 被忽略；给 `link` 时渲染为顶栏链接。

```ts
nav: [
  { text: '首页', link: '/' },
  {
    text: '示例',
    items: [
      { text: '图表与数学公式', link: '/guide/diagrams-math' },
      { text: '自定义页面', link: '/custom-page' },
    ],
  },
  { text: 'GitHub', link: 'https://github.com/openappsys/oaspress' },
],
```

- 链接以 `http://` 或 `https://` 开头时视为外链，渲染 `target="_blank" rel="noopener noreferrer"`。
- 站内链接自动走客户端 SPA 路由（同源、无扩展名或 `.html`、非 hash 链接）；点击分组下拉里的子项会同步顶栏与菜单项的 `aria-current="page"`。
- 分组下拉的交互与无障碍由 `oas-dropdown` / `oas-menu` 组件内置：点击开合、`↑` / `↓` / `Home` / `End` 键盘导航、`Enter` 选中、`Esc` 关闭并把焦点还给触发器、点击外部关闭，`aria-haspopup` / `aria-expanded` 自动同步；菜单子项为 `role="menuitem"`（站内项渲染为真实 `<a>`），气泡箭头精确指向触发按钮中心。
- `≤768px` 窄屏下分组下拉与单链接一并隐藏（导航由侧栏抽屉承担），保证顶栏不溢出。
- 约定：分组子项必须提供 `link`（缺 `link` 的子项在渲染期丢弃）；`link` 与 `items` 同时给出时按分组处理。

`footer` 可以是字符串，或 `{ text?: string, links?: { text: string, link: string }[] }`：

```ts
footer: {
  text: 'oaspress 文档站',
  links: [
    { text: '快速开始', link: '/guide/getting-started' },
    { text: 'GitHub', link: 'https://github.com/openappsys/oaspress' },
  ],
}
```

- **完全可选**：省略 `footer` 即不渲染页脚；只需要文案时可写成字符串（或 `{ text }`），`links` 也可省略。
- **单页隐藏**：某页 frontmatter 写 `footer: false` 可隐藏该页页脚，SPA 换页自动恢复；不配置 `footer` 时整站都没有页脚。

### 左侧边栏 `sidebar`

`sidebar` 由 `SidebarGroup`（`{ text, items, icon? }`）组成，子项 `SidebarLink` 为 `{ text, link, icon? }`：

- **图标可选**：`icon` 填 `@oas-ui/icons` 内置图标名，构建期/运行期查注册表内联为 SVG；未注册的名字静默省略，不写图标则渲染纯文字。
- **顺序即翻页顺序**：上一页 / 下一页（pager）按当前语言生效的 `sidebar` 扁平展开后推导，当前页不在 `sidebar` 中时不生成对应邻页链接。
- **无 JS 可用**：侧栏由 `<oas-sidenav>` 在构建期 SSR 直出全部真实 `<a>` 链接，浏览器升级后原位接管折叠增强（无 `role="menu"`，链接保持原生 Tab 顺序）。
- **层级**：一层分组 + 分组内链接列表，不做多级树嵌套（更深层级可用多个分组或子分组前缀表达）。
- **当前页高亮不只靠颜色**：当前页 `<a>` 带 `aria-current="page"`（至多一个），并配合字重加重 + 淡底胶囊与胶囊内左侧短指示条。
- **分组独立开合**：每个分组由各自标题按钮独立开合（无全收起总开关）；桌面端当前页所在分组初始展开，SPA 换页 / 语言切换时取「旧展开 ∪ 新页初始展开」的并集——你手动展开的分组跨页保留。
- **移动端进抽屉**：同一棵侧栏在移动端进入 `oas-drawer` 抽屉（顶栏汉堡钮开合，Esc / 遮罩关闭，SPA 换页前自动收起）；抽屉内触控目标与字号经组件公开 CSS 变量加大（`--oas-sidenav-link-min-height` / `--oas-sidenav-link-font-size` 等），站点样式只给宿主设变量、不写组件内部类名。站点完全未配置侧栏（`sidebar: []` 且各语言无侧栏）时不渲染侧栏列与抽屉入口，也不画空列竖线。
- **竖向连接线定制**：开启 `sidebarTreeLines` 后，连接线颜色 / 间隙可用 `--oas-sidenav-guide-color` / `--oas-sidenav-guide-pad` 定制（纯样式驱动、无 JS 时同样生效）。

## 骨架、间距与主题控件

### 页面骨架 `shellLayout`（站点级）

| 取值 | 布局形态 | 默认版心最大宽度 |
| --- | --- | --- |
| `'topbar'`（默认） | 上层通栏顶栏，下层左导航 / 中正文 / 右目录 | `1280px` |
| `'sidebar-first'` | 左栏通高（上品牌链接、下导航树），右栏上层吸顶顶栏、下层正文与右目录 | `1440px` |

移动端（`<=768px`）两种骨架都隐藏桌面侧栏，统一走顶栏汉堡钮与 `oas-drawer` 抽屉导航。

两种骨架共用同一套壳层组件与路由逻辑：页脚 / 上下页 / 页内目录 / SPA 换页 / 语言切换（含品牌链接文案与首页地址）行为完全一致；顶栏底线恒定 1px（不随滚动变化），`'sidebar-first'` 下品牌底线与顶栏底线在同一水平线贯通（T 形接头，RTL 自动镜像）。宽屏下整组列放进版心整体居中，列间内部间距不随屏幕变宽拉大，外侧留白左右对称——版心宽度可用 `spacing.maxWidth` 统一调整（见下节）。

### 品牌图标 `logo`（站点级）

配置品牌图标后，站点品牌区从纯文字升级为「图标 + 站点标题」，两种骨架的渲染位置：

- `'sidebar-first'`：左栏顶部的品牌链接（`.docs-brand`）渲染 28×28 图标 + 标题文字；
- `'topbar'`：顶栏 `oas-app-bar` 改用 `slot="title"` 富标题插槽渲染图标 + 标题文字
  （组件检测到插槽内容后自动隐藏 heading 属性文字，页面始终只显示一份标题）。

```ts
export default {
  // ...
  logo: '/logo.svg',
}
```

行为要点：

- 图标文件放内容目录的 `public/` 下（如 `public/logo.svg`），配置写根绝对地址
  `'/logo.svg'`；启用 `base` 时输出地址自动拼前缀（`/docs/logo.svg`）；
- `img` 输出 `alt=""` 作为装饰性图标，可读名称由旁侧的品牌文字（站点标题）提供；
- SPA 换页随壳层品牌区同步、图标不丢失；`logo` 与 `favicon` 相互独立，可共用同一图标文件；
- 未配置时各骨架保持原纯文字品牌区不变。

### 边距与列宽 `spacing`（站点级）

`spacing` 的每个键映射一个 CSS 变量，未设置的键保持当前骨架原有几何不变：

| 键 | 映射 CSS 变量 | 含义 | 未设置时的默认值 |
| --- | --- | --- | --- |
| `pageMargin` | `--docs-page-gutter` | 整体左右页边距（顶栏内行同步对齐） | 桌面 `24px`、移动 `16px` |
| `maxWidth` | `--docs-layout-max-width` | 整体版心最大宽度 | `'topbar'` `1280px`、`'sidebar-first'` `1440px` |
| `sidebarMainGap` | `--docs-sidebar-main-gap` | 左栏分隔线到正文左缘间距 | `'topbar'` `28px`、`'sidebar-first'` `24px` |
| `mainTocGap` | `--docs-main-toc-gap` | 正文右缘到右目录左缘间距 | `28px` |
| `sidebarWidth` | `--docs-sidebar-width` | 侧栏列宽 | `244px` |
| `tocWidth` | `--docs-toc-width` | 右目录列宽 | `220px` |

合法值必须是「数字 + 单位」字符串：单位为 `px` / `rem` / `em` / `%` / `vw`，允许小数；**`0` 也必须带单位（写 `'0px'`，裸写 `'0'` 会被判非法）**。分号、括号、`var(...)` 或拼错单位都会被忽略并输出告警，白名单外的拼写错误键也会被告警提示，方便及时发现问题。

```ts
spacing: {
  pageMargin: '32px',
  maxWidth: '1440px',
  sidebarMainGap: '32px',
  mainTocGap: '24px',
}
```

也可以不写配置、直接覆写上表的公开 CSS 变量（写在站点样式 / 内联 `<style>` / `document.documentElement.style` 均可）；配置与变量叠加时由 cascade 决定先后，变量通道不依赖构建期产物。配置生效时页面 `<head>` 会输出 `<style data-docs-spacing>`（只含已配置且合法的键），纯 CSS 变量通道不需要该标签。

顶栏对齐由框架保持：`'topbar'` 的 Logo 与侧栏左缘、右侧控件与目录右缘对齐；`'sidebar-first'` 的右顶栏首项与正文左缘、trailing 与目录右缘对齐——调整间距不会破坏对齐关系。移动端 `pageMargin` 同样生效；侧栏与目录列宽在移动端隐藏、不参与布局，无横向溢出。

### 语言与主题控件外观（站点级）

- `langSwitch` 与 `themeSwitch` 互相独立：`'dropdown'` 为无边框文字下拉（`oas-select`），`'icon'` 为图标按钮加下拉菜单（语言用内置 `translate` 字形，主题用太阳/月亮图标并在菜单里保留「跟随系统 / 浅色 / 深色」三态）。
- `switchTrigger` 仅对 `'icon'` 外观的语言与主题下拉生效：
  - `'click'`（默认）：仅点击展开。
  - `'hover'`：输出 `trigger="click hover"`，鼠标悬停约 `150ms` 后自动展开、移出后约 `100ms` 关闭，点击同样可开合（悬停展开后的首次点击吸收回声不反手关闭）；触屏（`pointer: coarse`）下自动改为点按切换；键盘聚焦 + Enter / Escape 始终可达。
- 图标下拉恒带 `arrow-point-at-center`，气泡箭头中心精确指向触发图标中心。
- 版本徽标 `version` 支持字符串或 `{ text, href? }`，位于顶栏导航后、搜索入口前；`<=768px` 时自动隐藏，避免顶栏拥挤。
- 页面 `<body>` 带 `data-lang-switch` / `data-theme-switch` 标记当前外观模式，站点样式可按此定制。

### 主题三态与持久化

顶栏的主题控件在「跟随系统 / 浅色 / 深色」三态间切换，模式持久化在 localStorage `oaspress:theme`：

- **`auto`（缺省）**：跟随系统偏好 `prefers-color-scheme`，系统切换深浅色时实时响应；
- **`light` / `dark`**：固定浅色 / 深色。

主题以根元素 `dark` 类表达（遵循 oas-ui 主题约定，组件与站点 token 均带暗色变体）；首帧由 layout 内联防闪烁脚本按「存储值 + 系统偏好」提前应用，无闪白。历史存储值 `'dark'` / `'light'` 与三态值一致，升级无需迁移。构建期页面 HTML 不预知客户端偏好，控件当前值由客户端启动与 SPA 换页后回填。

颜色覆写：站点样式引用 `@oas-ui/theme` 的 CSS 变量 token（含 `html.dark` 暗色变体），不要写死色值。

## 使用 Tailwind CSS 定制样式

OASPress 不内置 Tailwind，但样式统一走 Vite 的 PostCSS 管线：在内容目录（与 `oaspress.config.ts` 同级）配置 PostCSS 插件，并在可选站点样式 `assets/site.css` 中引入 Tailwind 即可，无需改动框架配置。框架基线样式（`@oas-ui/theme` token 与 docs 基线）先加载、`assets/site.css` 最后加载，Tailwind 负责站点自己的页面内容与 Light DOM 定制。

### Tailwind CSS v4（推荐）

安装 `tailwindcss` 与 `@tailwindcss/postcss`，在内容目录创建 `postcss.config.mjs`：

```js
export default {
  plugins: {
    '@tailwindcss/postcss': {},
  },
}
```

在 `assets/site.css` 中只引入主题与工具类、**跳过 preflight**，并把 `--oas-*` 变量映射为 Tailwind 颜色，同时让 `dark:` 跟随站点的 `html.dark`：

```css
@layer theme, base, components, utilities;
@import "tailwindcss/theme.css" layer(theme);
@import "tailwindcss/utilities.css" layer(utilities);
/* 如自动扫描不到内容文件，显式指定源（路径相对本 CSS 文件） */
@source "../**/*.{md,html,ts,js,mjs}";

@custom-variant dark (&:where(.dark, .dark *));
@theme inline {
  --color-oas-primary: var(--oas-color-primary);
  --color-oas-bg: var(--oas-color-bg);
  --color-oas-surface: var(--oas-color-bg-elevated);
  --color-oas-text: var(--oas-color-text-primary);
  --color-oas-muted: var(--oas-color-text-secondary);
  --color-oas-border: var(--oas-color-border);
}
```

之后在自定义 HTML 页或正文 HTML 里即可使用 `bg-oas-surface text-oas-text border-oas-border` 等工具类；颜色引用 CSS 变量，亮色 / 暗色主题自动切换。

- **不要引入 preflight**（`tailwindcss/preflight.css`）：全局 reset 会覆盖框架的正文排版；
- **Tailwind 只作用于 Light DOM**：oas-ui 组件内部在 Shadow DOM 中，工具类改不到内部节点；组件皮肤请继续用 `--oas-*` 变量或 `::part(...)`，见[页面编写](/guide/authoring)里的 oas-ui 组件说明。

### Tailwind CSS v3

安装 `tailwindcss@3`、`postcss`、`autoprefixer`，在内容目录创建 `postcss.config.js` 与 `tailwind.config.js`：

```js
// tailwind.config.js
export default {
  content: ['./**/*.{md,html,ts,js,mjs}'],
  darkMode: ['class'],
  corePlugins: { preflight: false },
  theme: {
    extend: {
      colors: {
        'oas-primary': 'var(--oas-color-primary)',
        'oas-bg': 'var(--oas-color-bg)',
        'oas-surface': 'var(--oas-color-bg-elevated)',
        'oas-text': 'var(--oas-color-text-primary)',
        'oas-muted': 'var(--oas-color-text-secondary)',
        'oas-border': 'var(--oas-color-border)',
      },
    },
  },
}
```

在 `assets/site.css` 中引入 `@tailwind base; @tailwind components; @tailwind utilities;`（`preflight: false` 会避免 reset 覆盖基线排版）。

## 多语言 `locales`

多语言的整体工作机理——内容目录约定、链接前缀规则（配置里自动加、Markdown 正文里不自动加）、语言切换逻辑、界面词表 `ui` 覆写与 RTL 方向推导——统一写在[多语言与 RTL](/guide/i18n)专页，建议先读它再回来查字段。本节只保留字段速查：

启用规则：**必须显式声明 `root` 键才进入多语言模式**；只写 `{ 'zh-CN': { label: '简体中文' } }` 这种不含 `root` 的旧格式按单语言处理。`locales` 的键是 URL 前缀段，必须是 URL 安全段（字母开头，只含字母、数字、下划线或连字符），非法键配置加载期抛错。

每个 `LocaleOption` 可配置：

| 字段 | 类型 | 回退规则 |
| --- | --- | --- |
| `label` | `string`（必填） | 语言切换控件中显示的名称 |
| `lang` | `string` | `option.lang` 优先；root 缺省回退顶层 `lang`，其他语言缺省取键名本身（如 `'en'`） |
| `dir` | `'ltr' \| 'rtl'` | `option.dir` 显式指定优先；root 缺省回退顶层 `dir` 再按 `lang` 推导，其余语言直接按 `lang` 推导（RTL 语言清单见[多语言与 RTL](/guide/i18n)） |
| `title` | `string` | 缺省回退顶层 `title` |
| `description` | `string` | 缺省回退顶层 `description` |
| `nav` | `NavItem[]` | 缺省回退顶层 `nav`（建议各语言显式配置） |
| `sidebar` | `SidebarGroup[]` | 缺省回退顶层 `sidebar`（链接加语言前缀） |
| `footer` | `string \| FooterConfig` | 缺省回退顶层 `footer` |
| `ui` | `Partial<UiStrings>` | 在内置词表上逐键覆盖（内置跟随组件库支持 17 个语种，未覆盖语言回退英文；常用键与 zh / en 内置值对照见[多语言与 RTL](/guide/i18n)） |

## 多版本文档 `versions`

配置 `versions` 让历史版本与当前版本共存于同一站点（站点级配置）：本地版本给
`label` + `prefix` + `dir`（版本内容目录，相对配置文件目录），外链版本给
`label` + `href`，`dir` 与 `href` 二选一。配置后顶栏版本徽标升级为**版本切换
下拉**（当前项打勾；菜单第一项固定当前主版本）；未配置时保持原 `version`
文字徽标行为一字不变。

```ts
versions: {
  // 当前主版本显示名；缺省回退 version 的 text，再回退 'latest'
  currentLabel: 'v1.2',
  items: [
    { label: 'v0.9', prefix: 'v0.9', dir: './versions/v0.9' },
    { label: '旧版站点', href: 'https://v0.example.com/' },
  ],
}
```

路由规则（版本前缀在语言前缀**之后**，与多语言正交组合）：

| 页面 | root 语言 | 非 root 语言（版本目录含 `en/` 子目录时） |
| --- | --- | --- |
| 当前版本 | `/guide/a` | `/en/guide/a` |
| 本地版本（prefix = `v0.9`） | `/v0.9`、`/v0.9/guide/a` | `/en/v0.9`、`/en/v0.9/guide/a` |

- **版本目录结构**与普通 `contentDir` 相同（`.md` / `.html`，顶层默认语言、
  `en/` 等为各语言子目录）；目录内非页面目录（如 `assets/`）不扫描为页面；
  静态资源走全站共享 `public/`。
- **校验规则**（配置加载期抛清晰中文错误）：`label` 非空必填；`dir` 与 `href`
  二选一；`prefix` 匹配 `/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/` 且不与 locale key
  （含 `root`）或其他版本重复；外链 `href` 以 `http(s)://` 或 `/` 开头且不重复。
  另外本地版本 `prefix` 不得与主内容顶层路径段（含各语言目录下的首段）同名：
  构建或 dev 启动时同名冲突会明确报错，dev 热重载遇到冲突保留当前运行中的
  服务并输出警告。
- **版本页壳层**：侧栏 / 上下页 / 面包屑在版本空间内闭环（侧栏链接自动套版本
  前缀再套语言前缀；`item.sidebar` 可给该版本专属侧栏，缺省回退顶层 `sidebar`）；
  面包屑与品牌链接指向版本首页；顶栏 `nav` 与页脚保持指向主站。
- **版本切换下拉**：菜单项目标按「同语言对应页 → 同语言版本首页 → root 语言
  版本首页 → 该版本真实存在的第一个路由」回退链计算，每一级都经路由集合校验、
  全部落在真实路由上（空版本目录不生成菜单项，零死链）；SPA 换页后自动同步
  勾选态与触发器文字；外链项新窗口打开。
- **SEO**：版本页正常产出 canonical / og:url 并进入 `sitemap.xml`，参与 Pagefind
  搜索索引；`llms.txt` / `llms-full.txt` 与每页 `.md` 镜像聚焦当前主版本内容
  （版本页不进 llms、不写镜像，head 无 markdown alternate）。
- **主扫描排除**：版本目录子树（无论在 `contentDir` 外还是嵌套其中）都从主内容
  扫描剔除，历史版本只按 `/<prefix>/...` 路由构建一次，不产生重复页面；构建期
  死链检查覆盖版本页全部渲染链接。
- **dev 支持**：版本路由实时渲染；版本目录（含 `contentDir` 外）的 `.md` /
  `.html` 变更走同一内容热更新链路；配置热重载增删 `versions.items` 自动生效。
- 历史版本内容由本地目录或外链提供，框架**不自动拉取 git 分支构建**（需要时在
  CI 里 checkout 后把目录交给 `dir` 即可）。

## 子路径部署 `base`

本站默认绑定主域 `https://oaspress.dev` 走根路径部署（`base` 留空）。仅在未绑自定义域名、
需要挂在域名子路径下（如 GitHub Pages 项目地址 `https://<user>.github.io/<repo>/`）时配置
`base`（站点级）。缺省 `undefined` 表示根路径部署（本站 `oaspress.dev` 即此模式）。

```ts
export default {
  // 主站根路径部署（默认）：siteUrl 写域名根、base 省略，canonical 如 https://oaspress.dev/guide
  siteUrl: 'https://oaspress.dev',
  // 子路径回退部署（未绑自定义域名时）才配置 base：
  // siteUrl: 'https://<user>.github.io', base: '/oaspress/'（canonical 如 https://<user>.github.io/oaspress/guide）
} satisfies DocsConfig
```

归一与校验规则（配置加载期执行）：

- `'oaspress'` / `'/oaspress'` / `'/oaspress/'` 自动归一为 `'/oaspress/'`；
  多级子路径 `'/docs/v2'` → `'/docs/v2/'`，内部重复斜杠折叠；
- 空串 / `'/'` / 非字符串视为未配置（根路径）；
- 含 `://`（完整 URL）、`.` / `..` 相对段、反斜杠、控制字符或 `?` / `#` 抛出
  清晰中文配置错误——域名部分请写在 `siteUrl`。

行为要点：

- **产物平铺挂载模型**：`build` 产物仍平铺在 `outDir` 根，不在产物里再嵌一层
  base 目录；把整个产物目录挂到服务器子路径即可（GitHub Pages 项目站点、
  Nginx 子路径 alias 等部署模型通用）。
- **生成侧统一加前缀**：导航 / 侧栏 / 上下页 / 面包屑 / Hero / favicon / 版本
  徽标 / 社交链接 / 页脚、客户端脚本与 CSS、搜索索引入口、canonical / og:url /
  og:image / hreflang / markdown 镜像 alternate、sitemap `<loc>`、robots Sitemap
  行、llms 链接、自定义 head 标签里 `link[href]` / `script[src]` 以 `/` 开头的
  站内地址，全部输出带 base 前缀（外链 / 锚点原样）。内部核心路由（语言与版本前缀、
  pager 推导、面包屑定位、`aria-current` 匹配）不带 base，与根路径部署行为一致。
- **服务侧自动剥前缀**：dev / preview 把带前缀请求剥回核心路由后走原有逻辑；
  访问 `/` 或 base 无尾斜杠形态 302 到 `<base>/`；base 之外的页面类请求 302
  归位到带前缀路径；Vite 内部路径与 `/pagefind/*` 不受影响。
- **客户端闭环**：每页 `<html data-base>` 携带前缀；SPA 换页、语言切换、版本
  切换、搜索结果跳转全部落在带前缀的真实路由上，懒加载组件 chunk 与 Pagefind
  索引在子路径下正常加载。
- **死链检查**：带前缀链接先剥 base 再校验，产物平铺模型下两类写法都能对上
  真实产物；markdown 正文站内根绝对链接与图片 `src` 构建期自动补前缀，
  构建绿即上线真链接。
- **markdown 正文自动补前缀**：正文里的站内**根绝对**链接与图片 `src`（如
  `/guide/x`、`/img.png`）由构建期渲染规则自动补 base 前缀；外链 `https:`、
  协议相对 `//`、相对路径 `./x` / `x`、`#hash` 锚点原样不变。自定义 `.html`
  页为原样输出 HTML，站内引用请写相对路径或自行带前缀。
- **自定义域名根路径部署**：绑定独立域名时 `base` 留空即可。

## 构建期死链检查

`build` 在全部产物（页面 HTML、404、静态资源、搜索索引等）写完后，默认对渲染产物执行一次内部死链检查（毫秒级纯 Node 扫描）：发现死链时构建失败并逐条列出 `[源页路由] href → 原因`（最多列 100 条），进程退出码 1——在 CI / 部署前拦住坏链上线。

- **扫描范围**：`outDir` 内全部 `.html`（跳过 `pagefind/` 与 `.vite/` 目录）中的 `<a href>`；`<script>` / `<style>` / HTML 注释内的文本不会误报（代码示例里的假链接、脚本字符串里的标签都不会被当成链接）。
- **校验规则**：
  - 目标页面路由真实存在（含 404 页对应路由与 `/x/index`、`/x.html` 别名形态），相对路径（`./b`、`../c`）与根绝对路径按浏览器 URL 语义解析；
  - 页内 `#锚点` 在目标页真实存在（支持 URL 编码锚点与 `&amp;` 等 HTML 实体）；
  - 指向静态文件的链接（`public/` 拷贝的 `/favicon.svg`、`.md` 镜像、PDF 等）真实存在；
  - 外链（`https:` / `mailto:` / `tel:` 等任何协议）与协议相对 `//` 链接跳过。
- **dev 服务不受影响**：死链检查只在 `build` 期执行，dev 下自由编写与预览。
- **豁免（`ignoreDeadLinks`）**：`true` 完全跳过检查；字符串数组为豁免名单——每个模式与链接完整 `href` 或其去掉 hash / query 的路径部分精确相等，以 `*` 结尾则做前缀匹配（如 `'/archive/*'` 豁免 `/archive/` 下全部链接），空字符串模式被过滤。多语言站建议每个 locale 配齐真实存在的 sidebar 链接，确需保留的例外用名单精确豁免，不建议直接 `true` 全关。

## 完整配置示例（含多语言与站点级外观）

```ts
import type { DocsConfig } from 'oaspress'

export default {
  title: 'OASPress',
  description: '原生、框架无关的内容站框架',
  lang: 'zh-CN',
  siteUrl: 'https://oaspress.dev',
  favicon: '/favicon.svg',
  logo: '/logo.svg',
  ogImage: '/og-image.jpg',
  author: 'OpenAppSys',
  search: true,
  shellLayout: 'sidebar-first',
  sidebarTreeLines: false,
  langSwitch: 'icon',
  themeSwitch: 'icon',
  switchTrigger: 'hover',
  version: { text: 'v0.1.3', href: 'https://github.com/openappsys/oaspress/releases' },
  nav: [
    { text: '首页', link: '/' },
    { text: '快速开始', link: '/guide/getting-started' },
  ],
  sidebar: [
    {
      text: '指南',
      items: [
        { text: '介绍', link: '/' },
        { text: '快速开始', link: '/guide/getting-started' },
        { text: '配置参考', link: '/guide/configuration' },
      ],
    },
  ],
  footer: { text: 'oaspress', links: [{ text: '快速开始', link: '/guide/getting-started' }] },
  locales: {
    root: { label: '简体中文', lang: 'zh-CN' },
    en: {
      label: 'English',
      lang: 'en',
      description: 'A native, framework-agnostic content site framework',
      nav: [{ text: 'Guide', link: '/guide/getting-started' }],
      sidebar: [
        {
          text: 'Guide',
          items: [
            { text: 'Getting started', link: '/guide/getting-started' },
            { text: 'Configuration reference', link: '/guide/configuration' },
          ],
        },
      ],
    },
    ar: {
      label: 'العربية',
      lang: 'ar', // dir 自动推导为 rtl
      nav: [{ text: 'الرئيسية', link: '/' }],
      sidebar: [{ text: 'الدليل', items: [{ text: 'مقدمة', link: '/' }] }],
    },
  },
} satisfies DocsConfig
```

继续阅读：[页面编写](/guide/authoring) 或 [构建与部署](/guide/deployment)。
