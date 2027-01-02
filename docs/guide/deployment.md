---
title: 构建与部署
description: oaspress build 产物结构、SEO 与 llms 发现文件、预览验证及 GitHub Pages / Nginx 部署方法
---

# 构建与部署

oaspress 的构建在本地或 CI 上一次性完成：输出的 `dist/`（即 `outDir`）是纯静态目录，不含 Node 服务端运行要求，可以托管到任何静态 Web 服务器、对象存储或 Pages 服务上。

## 执行构建与预览

```bash
# 在包含 oaspress.config.ts 的目录执行（或用 --config 指定配置文件）
oaspress build
oaspress preview --port 4181
```

本仓库（monorepo）在根目录执行时：

```bash
pnpm build      # 先构建 packages/oaspress（tsc），再构建示例站输出到 docs/dist
pnpm preview    # oaspress preview --port 4181
```

`build` 阶段依次完成：

1. 解析 `contentDir`（默认 `.`）与 `outDir`（默认 `dist`），相对**配置文件所在目录**计算绝对路径；
2. 扫描全部 `.md` 与 `.html` 内容文件，收集代码围栏语言并为 Shiki 预加载对应语言；
3. 校验客户端入口与页面级模块脚本不含 `'@oas-ui/ui'` 全量入口导入（除非 `allowBarrelImport: true`），随后用 Vite 以 `base: './'` 打包客户端入口和全部页面脚本，文件名带 hash；
4. 渲染所有页面并套用壳层模板，按目录式结构写入 `index.html`，另在根目录写一份 `404.html`；
5. 写入 SEO 与发现文件（`robots.txt`、可选 `sitemap.xml`、可选 `llms*` 与 `.md` 镜像），最后用 Pagefind 对产物建搜索索引（失败即中止构建）。

::: warning `outDir` 会被清空重建
Vite 构建配置了 `emptyOutDir: true`（build 时先清空 `outDir`）。请确保 `outDir`（如 `docs/dist`）只用于构建输出，不要把需要保留的手写文件放在里面；手写静态文件请放进 `contentDir/public/`。
:::

## 构建产物结构

以示例站（配置文件在 `docs/oaspress.config.ts`，`outDir` 默认 `dist`）为例，产物位于 `docs/dist/`：

```text
docs/dist/
├── index.html                     # 首页（路由 /）
├── 404.html                       # 404 页（带 noindex，不进 sitemap / 搜索索引）
├── 500.html                       # 错误页（内容根 500.md 渲染；未提供时内置自包含页）
├── guide/
│   ├── getting-started/index.html # /guide/getting-started
│   └── ...                        # 其余指南页按目录式落盘
├── custom-page/index.html         # /custom-page
├── en/                            # 非 root 语言前缀目录
│   └── index.html
├── assets/                        # Vite 打包的 hash JS / CSS 与静态资源
│   └── client-<hash>.js
├── pagefind/                      # Pagefind 搜索索引与运行文件（search !== false 时）
├── favicon.svg                    # public/ 下的文件原样复制到根
├── og-image.jpg
├── robots.txt                     # 总是生成
├── sitemap.xml                    # 仅配置了 siteUrl 时生成
├── rss.xml                        # blog.rss 开启且配置 siteUrl 时生成
├── llms.txt                       # llms !== false 时生成
├── llms-full.txt                  # llms !== false 时生成（只含 Markdown 页原文）
└── guide/*.md                     # 每个 Markdown 页的原文镜像（frontmatter 已剥离）
```

`public/` 目录（位于 `contentDir` 下）里的文件在构建时按原目录结构复制进 `outDir`（先于页面与生成文件写入；若与生成文件同名，如 `sitemap.xml`、`llms.txt`，以框架生成物为准）。`public/` 里的 `.md` 和 `.html` 不会被扫描成内容页，也不要往 `public/` 里放 `index.html`（会覆盖首页）。

dev 下 `public/` 同样直接可用：`/xxx.svg` 这类带扩展名的请求由 dev 服务器直接从 `public/` 读取返回（页面路由中间件不拦截资源请求）；preview 阶段产物已在 `outDir` 内，自然可访问。favicon 与品牌 logo 也放这里，用 `favicon` / `logo` 配置写入每页（字段细节见[配置参考](/guide/configuration)）。

### 多版本目录的部署注意（`versions`）

配置 `versions` 时，全部本地历史版本页**一次性随当前版本构建输出**：产物里的
`/v0.1/...`、`/en/v0.1/...` 就是普通静态目录（`dist/v0-1/guide/a/index.html`），
静态服务器无需任何额外配置即可直接服务；sitemap.xml 与各版本页 canonical 自动
带上版本路径。历史版本内容来自本地目录或外链，框架不自动拉取 git 分支构建
（详见「配置参考 → 多版本文档 `versions`」）。

## SEO 与 llms 发现配置

### `siteUrl` 开启的绝对 URL 输出

配置 `siteUrl`（如 `https://oaspress.dev`，末尾斜杠自动去掉）后：

- 每页 `<head>` 输出 `<link rel="canonical" href="...">` 与 `og:url`；
- 生成 `sitemap.xml`（包含全部 `.md` 与 `.html` 页面，不含 404；根路由规范为 `{siteUrl}/`）；
- `robots.txt` 在 `User-agent: *` 与 `Allow: /` 之后追加 `Sitemap: {siteUrl}/sitemap.xml`；
- `llms.txt` 中的页面链接使用绝对 URL；多语言且配置 `siteUrl` 时还输出 `hreflang` alternate 链接（各语言互指，并带 `x-default` 指向默认语言）。

不配 `siteUrl` 时仍会生成 `robots.txt`、`llms.txt` 与 `.md` 镜像，但跳过 canonical、`og:url` 与 `sitemap.xml`，llms 链接退化为站点相对路由。

### head 元信息与 JSON-LD

每页 `<head>` 由构建期生成（SPA 换页时客户端路由同步更新或移除相应标签）：

- `<title>` 与 `meta description`（`description` 按 frontmatter → 语言配置 → 站点描述回退）；
- Open Graph（`og:type=website`、`og:site_name`、`og:title`、`og:description`、`og:url`、可选 `og:image`）；
- Twitter card（未配 `ogImage` 时为 `summary`，配了 `ogImage` 时为 `summary_large_image`）；
- `<meta name="generator" content="oaspress">`；
- JSON-LD（`application/ld+json`）：`WebSite` + `WebPage`（配了 `author` 时含作者），非首页且能在 sidebar/nav 定位层级时附带 `BreadcrumbList`；JSON 内容把 `<`/`>`/`&` 与 U+2028/U+2029 转义为 `\uXXXX`，防止 `</script>` 提前闭合脚本标签；
- llms 开启时输出 `<link rel="alternate" type="text/markdown" href="...">` 指向当前页的 `.md` 原文镜像。

### `llms` 配置（面向 LLM 读取）

`llms` 默认开启，设为 `false` 关闭 `llms.txt`、`llms-full.txt`、每页 `.md` 镜像与 head 中的 alternate 链接。设为对象时可覆盖文件头部标题与描述：

```ts
llms: {
  title: '我的产品文档',
  description: '面向开发者的完整使用说明',
}
```

- `llms.txt` 按 `sidebar` 分组列出 `- [标题](链接): 描述`，多语言按语言分节，不在 `sidebar` 里的页面归入「其他」（`ui.otherGroup` 可改文案）组。
- `llms-full.txt` 拼接全部 Markdown 页正文（去掉 frontmatter），自定义 `.html` 页因为没有 Markdown 源文不纳入。
- 每页 `.md` 镜像按**源文件相对路径**写入（例如路由 `/components` 来自 `components/index.md`，镜像就是 `/components/index.md`；head 里的 alternate 链接与落盘位置严格一致）。

### 搜索索引

`search` 默认开启：构建末尾通过 Pagefind 的 Node API 对 `outDir` 生成静态索引 `outDir/pagefind/`，浏览器端在打开搜索弹层（顶栏按钮或快捷键）时按需动态加载，不打进主客户端包。设 `search: false` 会跳过索引并不渲染顶栏搜索入口。

## 静态托管要求

- **必须通过 HTTP 服务访问**：构建资源引用使用页面相对路径或带 base 的根绝对路径，而页面内链接是站点绝对路径（`/guide/...`，配置 `base` 后为 `/<base>/guide/...`）。直接双击 HTML 文件用 `file://` 打开时静态文字能看到，但浏览器会因 `file://` 下模块脚本 CORS 限制而阻止脚本执行和 SPA 跳转。
- **域名根路径与子路径都支持**：部署到 `https://oaspress.dev/` 这类根路径无需额外设置；挂到 `https://example.com/oaspress/` 子路径时配置 `base: '/oaspress/'`（见下方「部署到子路径（`base`）」），全部站内链接与 SEO 输出会自动带前缀。
- **404 回退**：访问未知路由时应返回 `404.html` 并保持 HTTP 状态码 `404`（内置 `preview` 服务器与 Nginx 标准配置均如此）；dev 对未知路由同样返回同构 404 页。

### 方式一：内置 preview 服务器（验证首选）

```bash
oaspress preview --port 4181 --host localhost
```

内置 `preview` 直接服务 `outDir`：目录路径自动解析其中的 `index.html`；请求不存在的页面时，若扩展名为空或 `.html`，返回 `404.html` 并带 HTTP `404` 状态（静态资源缺失返回纯文本 404）。

### 方式二：Nginx 托管

把 `outDir` 作为站点根目录：

```nginx
server {
    listen 80;
    server_name oaspress.dev;
    root /var/www/oaspress/dist;
    index index.html;

    location / {
        try_files $uri $uri/ =404;
    }

    error_page 404 /404.html;
    location = /404.html {
        internal;
    }
}
```

`$uri/` 命中目录时会由 `index index.html` 找到构建出的 `<route>/index.html`，未知路径交给 `error_page` 输出带 `noindex` 的 `404.html`。

### 方式三：GitHub Pages

1. **构建与发布目录**：在 GitHub Actions 或本地执行 `pnpm build`，把 `outDir`（示例站为 `docs/dist`）发布到 GitHub Pages。
2. **绑定自定义域名 `oaspress.dev`**：在内容目录的 `public/` 下放一个 `CNAME` 文件，内容为纯域名一行，构建时会被原样复制到产物根目录：

   ```text
   oaspress.dev
   ```

   对应路径是 `docs/public/CNAME` → 构建后为 `docs/dist/CNAME`。

   本仓库已提供 `docs/public/CNAME`（内容为 `oaspress.dev`），会随 Pages 构建一并发布；
   另一个域名 `oaspress.com`（及 `www.oaspress.com`）可在 DNS 服务商 / Cloudflare 配置
   301 重定向规则指向 `https://oaspress.dev`（保留 HTTPS 跳转）。
3. **DNS 解析**：在域名注册商 DNS 里把 `oaspress.dev` 的 A/AAAA 记录指向 GitHub Pages 官方 IP，或按 GitHub 文档配置 ALIAS/ANAME；开启 HTTPS（`.dev` 后缀强制要求 HTTPS，GitHub Pages 签好证书后即可正常访问）。
4. **验证路径**：访问 `/`、任一嵌套指南页、`/en/guide/getting-started`，以及一个故意不存在的地址确认返回自定义 404 页面。

## GitHub Actions 自动部署与发布

仓库内置两条发布流水线（`.github/workflows/`），可直接使用：

### GitHub Pages 部署（`deploy-pages.yml`）

- **触发**：push 到 `main` 自动部署；`workflow_dispatch` 手动触发。
- **前置配置**：仓库 Settings → Pages → Source 选择 **GitHub Actions**（否则部署步骤无法落位）。
- **自定义域名**：在 Settings → Pages 把 Custom domain 设为 `oaspress.dev`（Source 为 GitHub Actions 时以 Pages 设置中的 Custom domain 为准；仓库 `docs/public/CNAME` 也已写入 `oaspress.dev` 随产物发布）。
- **主域与默认根路径**：`docs/oaspress.config.ts` 默认 `siteUrl` 为 `https://oaspress.dev`、`base` 留空（根路径部署），无需配置仓库 Variables 即可部署主域。
- **子路径部署（仅未绑自定义域名时）**：GitHub Pages 默认项目地址 `https://<user>.github.io/<repo>/` 需要在仓库 Variables 配 `OASPRESS_BASE`（如 `/oaspress/`）与 `OASPRESS_SITE_URL`（origin 根地址，如 `https://<user>.github.io`），或手动触发时经 inputs 传入。优先级：**手动 inputs > 仓库 Variables > 配置文件默认值**（默认 `siteUrl` + 根路径不启用 `base`）。

### npm 发布（`release.yml`）

- **认证与权限**：workflow 已声明 `contents: read` + `id-token: write`（OIDC 必需），发布步骤统一在包目录用 `npm` CLI（Node 24 并升级 `npm@latest` 确保满足 OIDC 与 `npm stage publish` 所需的 npm ≥ 11.15.0）。
- **三种手动模式（`workflow_dispatch` 的 `mode`）**：
  - `dry-run`（默认）：只执行 `npm pack --dry-run` 打包核验，不写 registry（仓库当前版本 `0.1.3`）；
  - `stage`：执行 `npm stage publish` 推入暂存区（Secret `NPM_TOKEN` 配不开 bypass 2FA 的 granular access token，Packages 读写权限；也可走允许 stage 的 OIDC 权限），由维护者到 npmjs.com 个人 **Account Settings → Staged Packages** 审阅并输 2FA 批准后才公开；新包首次 stage 时 registry 会自动发布公开的 `0.0.0-stage` 占位版本占住包名，`0.1.0` 内容在批准后才公开；
  - `oidc`：走 OIDC Trusted Publisher 免 token 执行 `npm publish --access public`（自动带 provenance 来源证明）。前置：包已存在于 npm，且其 Settings → Trusted Publisher 配好本 GitHub 仓（`openappsys/oaspress`）与 workflow 文件名 `release.yml` 并勾选允许 `npm publish`；新配的 Trusted Publisher 须在 **2 天内**完成首次成功发布以完成绑定验证。
- **tag 正式发布**：push `v*` tag（如 `v0.1.0`）与 `oidc` 模式同路径走 OIDC 免 token 直发。
- **版本一致性校验**：tag 去 `v` 前缀后必须等于 `packages/oaspress/package.json` 的 `version`，否则校验失败拦截发布。
- **发布前门禁**：自动执行包构建、`typecheck`、Vitest 单测与示例站构建（含死链检查）。

首版 `0.1.0` 的完整交付清单见根 `CHANGELOG.md`。

## 部署到子路径（`base`）

**本站主域为 `oaspress.dev`，绑定自定义域名后走根路径部署**（`base` 留空，`siteUrl` 为 `https://oaspress.dev`，例如首页 `https://oaspress.dev/`、指南页 canonical 为 `https://oaspress.dev/guide/getting-started`）。

只有**不绑定自定义域名、挂在域名子路径下**（最典型是 GitHub Pages 默认项目地址
`https://<user>.github.io/<repo>/`，或服务器上的某个子目录）时才配置 `base`：

```ts
export default {
  // 未绑自定义域名的 GitHub Pages 项目地址回退示例（主站 oaspress.dev 根路径部署时删掉 base）
  // siteUrl 只写协议 + 域名根；路径前缀由 base 表达，两者不重复写路径
  siteUrl: 'https://<user>.github.io',
  base: '/oaspress/',
  // ...
} satisfies DocsConfig
```

- **产物平铺**：`build` 产物仍平铺在 `outDir` 根（`dist/index.html`、
  `dist/guide/a/index.html`，不在产物里嵌一层 base 目录）。把**整个产物目录**
  发布到 GitHub Pages 仓库 gh-pages / Actions 工件即可，站点自动映射到
  `https://<user>.github.io/oaspress/`，不会出现双重嵌套路径。
- **全部输出自动带前缀**：顶栏 / 侧栏 / 上下页 / 面包屑链接、客户端脚本与
  CSS、搜索索引入口、canonical / og:url / sitemap / robots / llms / markdown
  镜像 alternate 全部带 `/oaspress/` 前缀（如 canonical =
  `https://<user>.github.io/oaspress/guide/a`）；SPA 换页、语言 / 版本切换、
  搜索跳转与懒加载组件在子路径下闭环工作。
- **本机验证**：`oaspress preview` 与 `oaspress dev` 都会按 `base` 处理请求——
  访问 `/` 或 `/oaspress`（无尾斜杠）302 到 `/oaspress/`，base 外的页面请求 302
  归位；构建后直接打开 `http://localhost:4181/oaspress/` 核对。
- **markdown 正文自动补前缀**：正文里的站内**根绝对**链接与图片 `src` 由构建期
  渲染规则自动补 base 前缀，按根路径习惯书写即可；外链、`//`、相对路径、
  `#hash` 原样。自定义 `.html` 页为原样输出 HTML，站内引用请写相对路径或自行
  带前缀。
- **绑定自定义域名**：自定义域名挂在根路径，`base` 留空即可（见上方 CNAME 步骤）。

## 服务端实时部署（`serve`）

除纯静态托管外，oaspress 内置生产级实时部署服务器（Node 长驻进程）：

```bash
oaspress serve   [--config <path>] [--port <n>] [--host <addr>] [--log-format <pretty|json>]   # 默认端口 4182
```

- **启动即全量构建**：与 `oaspress build` 完全同一条管线（客户端资产 / Pagefind 索引 / llms / sitemap / 404 / 500 全部落盘），随后以静态方式分发产物（支持 `config.base` 子路径，口径同 preview）；
- **内容实时上线**：递归监听内容目录（含 `versions` 本地版本目录），变更后防抖 200ms 自动全量增量重建（全站秒级）——内容改动无需手动重新 build / 上传；重建进独立 staging 目录、成功后**原子切换**服务根，失败保留旧版继续服务（旧 staging 按在途流量引用计数延迟删除，慢客户端不会被截断）；
- **失败不中断服务**：重建期错误（如临时死链）保留上一版产物继续服务，错误打印到终端；
- **配置变更需重启**：修改 `oaspress.config.ts` 后重启进程（dev 才有配置热重载）；
- **缓存与压缩口径**：HTML 一律 `Cache-Control: no-cache`；`/assets/*` 带 hash 长缓存 immutable、`/pagefind/*` 短缓存；产物侧 br/gzip 预压缩旁车内置（`Accept-Encoding` 协商分发），大流量仍建议前置 CDN / 反代；
- **优雅退出已内置**：SIGINT / SIGTERM → 等在途刷新收尾、掐空闲连接、清理 staging。

### 可观测性与运维面（v0.1.3）

- **`/healthz` 健康检查**：`GET /healthz`（支持 HEAD，不随 base 前缀偏移）返回 200 JSON——`{ ok, name, version, uptimeSec, generation, lastRefresh: { ok, at, durationMs?, error? } }`。进程存活即 200（K8s liveness 直接可用）；内容刷新失败仍 200（服务在用上一代内容），readiness 按 `lastRefresh` 字段自判；
- **结构化日志**：`--log-format json`（或环境变量 `OASPRESS_LOG_FORMAT`）输出单行 JSON（`{ time, level, msg, ... }`，请求访问日志含 `method / path / status / durationMs`），Loki / ClickHouse 直采；缺省 pretty 人读单行。stdout 为纯 JSON 契约通道，启动期配置归一告警等诊断信息走 stderr（结构化日志采集惯例，不混入日志流）；
- **自定义 500 页**：内容目录根放 `500.md`（title + 正文），serve 渲染失败时返回该页（构建产物同时落盘 `500.html` 供静态托管兜底）；未提供时回内置自包含错误页；
- **测试口径**：serve 全链路由 e2e 覆盖——`tests/e2e/serve.spec.ts`（初始上线 / no-cache / assets immutable / 内容热更新 / 404 / llms）与 `tests/e2e/serve-observability.spec.ts`（/healthz / 结构化日志 / 自定义 500 / 慢客户端 staging 删除），CI（Ubuntu verify + Windows windows-verify）全量跑。

适用场景：内容频繁更新、没有 CI 发布流程的内网知识库 / 自托管站点——`Docker` 内 `CMD ["oaspress", "serve", "--host", "0.0.0.0"]` 即一个内容改动自动上线的文档服务。纯静态托管仍是零运维首选，两种形态可并存（编辑期用 serve 实时预览上线，定稿后走 build 静态分发）。

## dev 与 build/preview 的差异

| 方面 | `oaspress dev`（开发模式） | `oaspress build` + `preview`（构建产物） |
| --- | --- | --- |
| 页面生成 | 每次请求动态渲染 Markdown 并套壳层 | 预先生成静态 `index.html` |
| 客户端脚本 | Vite dev server 提供入口虚拟模块 `virtual:oaspress-client`（包内运行时或站点自定义 `assets/client.ts`） | 带内容 hash 的静态 JS 文件（按需分包，动态 import 的组件在首次使用时加载） |
| 首帧 CSS | `/docs.css`（`@oas-ui/theme` token → 可选 `fallback/skins/glass` 皮肤层 → 包内基线样式 → 可选 `assets/site.css`）合成 | Vite 从入口虚拟模块的 CSS import 抽取出的 stylesheet（同顺序） |
| 内容热更新 | 改 `.md` / `.html` 后原地替换正文、TOC、上下页与 SEO，**保留滚动位置不整页刷新** | 不适用（预览的是固定构建产物） |
| 站点样式变更 | `assets/site.css` 修改会触发整页刷新 | 重新 build 后生效 |
| 站内搜索 | 启动时后台建轻量索引，内容变更防抖重建（就绪前弹层提示「准备中」） | 构建末尾生成 Pagefind 正式索引 |
| `llms` / `sitemap` / `.md` 镜像 | 按请求动态生成，内容与 build 一致 | 写入 `outDir` 静态文件 |
| `plugins` 生命周期钩子 | `transformHead` / `transformHtml` 每页实时生效；**`buildEnd` 不触发** | `transformHead` / `transformHtml` 构建每页时执行（`transformHtml` 在写文件与死链检查之前）；`buildEnd` 在死链检查通过后执行一次 |

配置与高亮语言的 dev 生效规则：

- **改配置文件自动生效（同进程关闭并重建 server）**：修改 `oaspress.config.ts`（或其 `import` 的本地依赖文件）经 `loadConfigFromFile` 重读成功后，自动关闭旧 server 并按新 `config` 全新创建监听，侧栏、`nav`、骨架、间距乃至 `contentDir`、`host` 变更都无需手动重启进程（CLI `--host` 优先；若改 `host` 导致原 URL 不通请看终端打印的新地址）；
- **写坏配置不挂服务也不刷新页面**：重读失败时保留当前运行中的 server 与页面不动，仅在终端输出告警，修正保存后自动恢复；
- **无需再为配置项手动重启进程**：全部配置字段在 dev 下都随重建自动应用（`preview` 预览的是固定构建产物，修改配置后需重新 `build` 并重启 preview 查看）；
- **内容文件新增高亮语言同样免重启**：dev 在内容热更新推送前自动检测变更文件里新增的围栏语言，动态 `loadLanguage` 补载后立即推送（此前按纯文本兜底显示的语言即刻着色，客户端拉到的新 HTML 直接带高亮）；不在 Shiki 内置语言表内的语言保持纯文本降级、不报错。dev 热更新机制（`import.meta.hot`）会在生产构建时被静态消除，不影响产物体积。

### 内容热更新的行为细节

dev 下 markdown / 自定义 HTML 内容变更**不整页刷新**，机制如下：

- dev watcher 把内容变更合并（120ms）后，通过 Vite HMR 自定义事件 `oaspress:content-changed` 推送给浏览器（`import.meta.hot` 监听，仅 dev 生效，构建产物中该代码被静态消除）；
- 客户端对当前路由重新 fetch（带 cache-bust 查询串）并**原地替换**内容区 / TOC / 上下页 / 壳层文案——不滚动、不移动焦点、不写 history，阅读位置完整保留；内容里的内联脚本与页面级模块脚本照常重新执行（页内计数器等状态会复位）；
- 当前路由已不存在（文件被删除）或加载失败 → 回退整页刷新兜底；
- 站点样式（`assets/site.css`）变更仍走整页刷新；
- TOC / 侧栏 active / title / head SEO 元信息随热更新一并同步（复用 SPA 换页的同一套替换逻辑）。

## 局域网访问（`host` / `--host`）

dev 与 preview 默认只监听本机回环（安全默认）：两者缺省都**绑定字面量 `'127.0.0.1'`**（dev 与 preview 同口径；显式 `'localhost'` 同样归一为 `'127.0.0.1'`——不依赖系统对 `localhost` 的解析结果，规避部分环境把 `localhost` 解析到 IPv6 回环 `::1` 带来的监听/访问不确定性；终端打印的 URL 仍显示 `localhost`，浏览器自带回环回退不影响访问）。其他机器或手机用本机局域网 IP（如 `http://<本机局域网IP>:4180/`）访问会连不上——因为该地址不在监听范围内，并非防火墙或路由问题（见下方对照表）。

两种开启方式（CLI 优先级高于配置）：

```bash
# 方式一：配置文件（oaspress.config.ts）
export default {
  // ...
  host: '0.0.0.0', // 监听全部网卡，局域网可访问；默认仅本机时可删去此行
}

# 方式二：CLI（临时覆盖配置）
oaspress dev --port 4180 --host 0.0.0.0
oaspress dev --port 4180 --host          # 裸 --host 等价于 0.0.0.0
oaspress preview --port 4181 --host 0.0.0.0
```

- `'0.0.0.0'`（或 `'::'`）为通配监听：dev 会额外打印 Vite 的 Local + Network 地址列表（含 `Network: http://<本机局域网IP>:4180/`），preview 会打印本机局域网 IPv4 地址提示；也可指定具体 IP（如 `'127.0.0.1'`）只绑该网卡。
- **dev 下改 `host` 自动重建监听**：dev 下修改配置文件 `host` 会自动关闭旧 server 并按新监听地址重建（CLI `--host` 显式传入时始终优先）；若监听地址变化导致原浏览器地址不可达，请打开终端打印的最新地址。preview 修改配置后需重启，影响构建的配置还需先重新 `build`。
- **新配置监听失败保留旧服务**：热重载写入无法监听的 `host`（拼错的地址等）时，dev 会回滚按上一份可用配置重建并继续服务（终端提示「回滚保留原配置的服务」），修正保存后自动重载生效；启动期端口被占用 / 非法 `host` 则直接给出带处置建议的中文报错并以非零码退出。
- 其他机器访问不通时，除确认已开放 `host` 外，还需检查**系统防火墙**是否放行对应端口（如 4180 / 4181）的入站连接。
- 缺省仅本机监听：不写 `host`、不传 `--host` 时，`dev` 与 `preview` 都绑定 `'127.0.0.1'`（显式 `'localhost'` 同样归一为 `'127.0.0.1'`）。

监听地址与可访问地址对照（显式配置值）：

| 监听地址（`host`） | `http://localhost:<p>/` | `http://127.0.0.1:<p>/` | `http://<本机局域网IP>:<p>/` |
| --- | --- | --- | --- |
| 缺省（归一绑定 `'127.0.0.1'`，dev / preview 同口径） | 可访问（浏览器对回环地址自动回退解析） | 可访问 | 不通 |
| 显式 `'localhost'`（归一为 `'127.0.0.1'`） | 可访问 | 可访问 | 不通 |
| `'127.0.0.1'` | 视本机 `localhost` 解析（解析到 `::1` 时不通） | 可访问 | 不通 |
| `'0.0.0.0'` / `'::'` | 可访问 | 可访问 | 可访问 |

## 上线前自检清单

1. `siteUrl` 已改为正式域名（本示例站为 `https://oaspress.dev`）。
2. `nav` 与每个语言的 `sidebar` 中的链接都指向真实存在的页面（没有跨语言死链）。
3. **构建期死链检查**（默认开启）会在 `build` 时扫描全部渲染产物的内部 `<a href>`，
   死链直接让构建失败并逐条列出源页面、链接与原因——CI 里跑 `oaspress build`
   即可在上线前拦住坏链；多语言站建议每个 locale 配齐真实存在的 sidebar 链接，
   确需保留的例外用 `ignoreDeadLinks` 精确豁免（`true` 完全跳过检查，不建议）。
4. 重新执行完整构建，并用 `preview` 验证首页、深层指南页、英文页、自定义页与 404 页面。
5. 切换浅色 / 深色 / 跟随系统三态，以及切换语言验证页面跳转与侧栏高亮。
6. 检查 `/sitemap.xml`、`/robots.txt`、`/llms.txt` 与某页的 `.md` 镜像均可正常访问。
7. 若使用本仓库模板，可运行 `pnpm test:a11y` 对构建产物做 WCAG 2.x A/AA 真实浏览器扫描。
