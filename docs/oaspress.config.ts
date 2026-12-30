/**
 * oaspress 示例站配置。
 * 注意：配置经 Vite loadConfigFromFile 打包加载，支持标准 TypeScript 与本地相对模块 import。
 */
import type { DocsConfig } from 'oaspress'
import katexPluginImport from '@vscode/markdown-it-katex'

// @vscode/markdown-it-katex 是 TS 编译的 CJS（exports.default = fn）：Node ESM import
// 拿到的是整个 exports 对象，真函数在其 .default 上——不解包会报 plugin.apply is not a function
const katexPlugin =
  typeof katexPluginImport === 'function'
    ? katexPluginImport
    : ((katexPluginImport as unknown as { default?: typeof katexPluginImport }).default ??
      katexPluginImport)

export default {
  title: 'OASPress',
  description: '原生、框架无关的文档站框架示例站点',
  // 站点根 URL（影响 canonical / og:url / sitemap / llms 链接）：主域 oaspress.dev（注册商购买域名后生效）；
  // 部署 workflow 可用 OASPRESS_SITE_URL 环境变量覆盖（未设置保持默认）
  siteUrl: process.env.OASPRESS_SITE_URL || 'https://oaspress.dev',
  // 子路径前缀：默认根路径不启用 base；GitHub Pages 默认项目地址部署时由部署
  // workflow 的 OASPRESS_BASE（如 /oaspress/）注入，绑定自定义域名根路径留空即可
  base: process.env.OASPRESS_BASE || undefined,
  lang: 'zh-CN',
  // 站点 favicon（public/ 下的静态资源，构建期原样复制进 dist）
  favicon: '/favicon.svg',
  // 品牌图标（public/ 下的静态资源）：品牌区升级为「图标 + 站点标题」（两种骨架均生效，
  // 与 favicon 可共用同一图标文件；地址自动带 base 前缀）
  logo: '/logo.svg',
  // 站内搜索（Pagefind 静态索引）：默认开启，显式写出以便演示；false 则跳过索引并隐藏搜索入口
  search: true,
  // 监听地址：开放局域网 IP 访问（默认仅本机可删去此行；dev 下修改 host 会自动重绑监听，CLI --host 优先于配置）
  host: '0.0.0.0',
  // 版本标识：顶栏导航后、搜索前渲染版本徽标；外链自动 target=_blank rel=noopener
  version: { text: 'v0.1.0', href: 'https://github.com/openappsys/oaspress/releases' },
  // 社交分享图（public/ 下的静态资源）：写入每页 og:image / twitter:image，
  // twitter:card 升级 summary_large_image；有 siteUrl 时站内相对路径转绝对 URL
  ogImage: '/og-image.jpg',
  // markdown 管线扩展：KaTeX 数学公式（SSR 零客户端 JS）+ Mermaid 图表（SSR 占位、
  // 客户端按需渲染）。本钩子在框架全部内置规则（含内置 fence 高亮渲染器）之后执行，
  // 覆写安全；接入教程见 /guide/diagrams-math。
  markdown: {
    config(md) {
      // KaTeX：$...$ 行内 / $$...$$ 块级在构建期渲染为静态 HTML（katex.renderToString），
      // 公式页客户端零公式 JS；语法错误默认 throwOnError，构建期即拦截不带病上线
      md.use(katexPlugin)

      // Mermaid：保存框架内置 fence 渲染器（Shiki 高亮），非 mermaid 围栏原样回落。
      // 用标准 renderer rule 签名逐参转发（markdown-it 15 的 env 参数类型带索引签名
      // 约束，从 md 实例现场拼参数会 typecheck 失败）
      const defaultFence = md.renderer.rules.fence
      md.renderer.rules.fence = (tokens, idx, options, env, self) => {
        const token = tokens[idx]!
        const lang = token.info.trim().split(/\s+/)[0] ?? ''
        if (lang !== 'mermaid' || !defaultFence) {
          return defaultFence
            ? defaultFence(tokens, idx, options, env, self)
            : self.renderToken(tokens, idx, options)
        }
        // 源码转义后内联进占位 div：无 JS 时显示可读源码文本，客户端渲染后替换为 <svg>。
        // 围栏行可写 alt="替代文本"（如 ```mermaid alt="登录判断流程图"），经 data-alt 传给
        // 渲染脚本注入 svg <title>（axe svg-img-alt 要求 role="img" 有替代文本）
        const source = md.utils.escapeHtml(token.content)
        const altMatch = /(?:^|\s)alt="([^"]*)"/.exec(token.info)
        const altAttr = altMatch ? ` data-alt="${md.utils.escapeHtml(altMatch[1]!)}"` : ''
        return `<div class="mermaid"${altAttr}>${source}</div>\n`
      }
    },
  },
  nav: [
    { text: '首页', link: '/' },
    { text: '指南', link: '/guide/getting-started' },
    {
      // 分组导航（一层）：父项 text + 子项 items；子链接写相对路由即自动加语言前缀
      text: '示例',
      items: [
        { text: '组件演示', link: '/components/demo' },
        { text: '自定义页面', link: '/custom-page' },
      ],
    },
    { text: 'GitHub', link: 'https://github.com/openappsys/oaspress' },
  ],
  sidebar: [
    // icon：可选，分组 / 子项前导图标（@oas-ui/icons 内置图标名），文档目录示例默认纯文字标题
    {
      text: '指南',
      items: [
        { text: '介绍', link: '/guide/introduction' },
        { text: '快速开始', link: '/guide/getting-started' },
        { text: '配置参考', link: '/guide/configuration' },
        { text: '页面编写', link: '/guide/authoring' },
        { text: '图表与数学公式', link: '/guide/diagrams-math' },
        { text: '换肤与定制', link: '/guide/theming' },
        { text: '多语言与 RTL', link: '/guide/i18n' },
        { text: '站内搜索', link: '/guide/search' },
        { text: '构建与部署', link: '/guide/deployment' },
        { text: '无障碍', link: '/guide/accessibility' },
        { text: '路线图', link: '/guide/roadmap' },
      ],
    },
    {
      text: '示例',
      items: [
        { text: '组件演示', link: '/components/demo' },
        { text: '自定义页面', link: '/custom-page' },
      ],
    },
  ],
  // 页面骨架：示例站用通高侧栏（左栏通高：上品牌链接、下导航树）；改为 'topbar' 即切回通栏顶栏 + 左导航 + 中正文 + 右目录
  shellLayout: 'sidebar-first',
  // 侧栏分组竖向连接线：默认关闭（纯缩进无竖线）；设为 true 即开启（两种骨架通用）
  // sidebarTreeLines: true,
  // 页面边距与栏间距自定义：全站统一版心（顶栏内行 / 首屏 / 卡片网格 / 页脚 / 内页同宽对齐）。
  // 1320 取在一线文档站容器区间（约 1060–1280）上沿：比 1240 更饱满大气、又比框架默认 1440
  // 更能避免首屏窄文案与右侧预览窗之间的大空档；小屏（≤1320）版心随视口 100% 自适应收缩。
  // 仅改 maxWidth，其余几何保持框架默认
  spacing: { maxWidth: '1320px' },
  // 顶栏切换控件外观：默认 'dropdown'（无边框文字下拉）；示例站设为 'icon'（图标按钮 + 菜单）便于查看。
  // 想单独用下拉把对应项改回 'dropdown' 即可（两项互相独立，可自由组合）
  langSwitch: 'icon',
  themeSwitch: 'icon',
  // 顶栏下拉菜单展开方式（顶栏导航分组与 'icon' 外观语言 / 主题下拉共用）：
  // 'click' 仅点击（框架默认）；'hover' 悬停展开 + 点击混合（触屏自动改为点按切换）。
  // 示例站启用 'hover' 便于体验。
  switchTrigger: 'hover',
  // 页脚完全可选：省略 footer（或页面 frontmatter `footer: false`）即不渲染页脚；
  // 官网只放站点级文案，避免把“组件演示”这类导航项重复到每页页脚
  footer: '基于 OASPress 构建 · 客户端零框架运行时',
  // 多语言：key 是 URL 前缀段——root 为默认语言（无前缀，内容取本目录顶层），
  // en 对应 /en/...（内容取 en/ 目录）；每语言可覆盖 title / description /
  // nav / sidebar / footer，缺省回退顶层配置。sidebar / nav 里的链接写相对
  // 路由即可，构建期自动加该语言前缀（root 不加）。
  locales: {
    root: { label: '简体中文', lang: 'zh-CN' },
    en: {
      label: 'English',
      lang: 'en',
      description: 'Example site of the native, framework-agnostic docs site framework',
      nav: [
        { text: 'Home', link: '/' },
        { text: 'Guide', link: '/guide/getting-started' },
        {
          // en 树与 zh 全镜像：分组列出全部真实存在的示例页，避免死链
          text: 'Examples',
          items: [
            { text: 'Component demo', link: '/components/demo' },
            { text: 'Custom page', link: '/custom-page' },
          ],
        },
        { text: 'GitHub', link: 'https://github.com/openappsys/oaspress' },
      ],
      sidebar: [
        {
          text: 'Guide',
          items: [
            { text: 'Introduction', link: '/guide/introduction' },
            { text: 'Getting started', link: '/guide/getting-started' },
            { text: 'Configuration reference', link: '/guide/configuration' },
            { text: 'Writing pages', link: '/guide/authoring' },
            { text: 'Diagrams & Math', link: '/guide/diagrams-math' },
            { text: 'Theming', link: '/guide/theming' },
            { text: 'i18n & RTL', link: '/guide/i18n' },
            { text: 'Site search', link: '/guide/search' },
            { text: 'Build & deployment', link: '/guide/deployment' },
            { text: 'Accessibility', link: '/guide/accessibility' },
            { text: 'Roadmap', link: '/guide/roadmap' },
          ],
        },
        {
          text: 'Examples',
          items: [
            { text: 'Component demo', link: '/components/demo' },
            { text: 'Custom page', link: '/custom-page' },
          ],
        },
      ],
      footer: 'Built with OASPress · Zero client framework runtime',
    },
    // RTL 演示：不写 dir，html dir 由 lang 'ar' 自动推导为 rtl
    //（ar 树与 zh / en 全镜像：nav / sidebar 列出该语言真实存在的全部页面）
    ar: {
      label: 'العربية',
      lang: 'ar',
      description: 'موقع توضيحي لإطار عمل مواقع التوثيق الأصيل المستقل عن الأطر',
      nav: [
        { text: 'الرئيسية', link: '/' },
        { text: 'الدليل', link: '/guide/getting-started' },
        {
          // 分组导航（一层）：与 zh / en 树同构，子链接写相对路由即自动加 ar 前缀
          text: 'أمثلة',
          items: [
            { text: 'عرض المكوّنات', link: '/components/demo' },
            { text: 'صفحة مخصصة', link: '/custom-page' },
          ],
        },
        { text: 'GitHub', link: 'https://github.com/openappsys/oaspress' },
      ],
      sidebar: [
        {
          text: 'الدليل',
          items: [
            { text: 'مقدمة', link: '/guide/introduction' },
            { text: 'البدء السريع', link: '/guide/getting-started' },
            { text: 'مرجع الإعدادات', link: '/guide/configuration' },
            { text: 'كتابة الصفحات', link: '/guide/authoring' },
            { text: 'المخططات والصيغ الرياضية', link: '/guide/diagrams-math' },
            { text: 'تخصيص السمة', link: '/guide/theming' },
            { text: 'تعدد اللغات و RTL', link: '/guide/i18n' },
            { text: 'البحث في الموقع', link: '/guide/search' },
            { text: 'البناء والنشر', link: '/guide/deployment' },
            { text: 'إمكانية الوصول', link: '/guide/accessibility' },
            { text: 'خارطة الطريق', link: '/guide/roadmap' },
          ],
        },
        {
          text: 'أمثلة',
          items: [
            { text: 'عرض المكوّنات', link: '/components/demo' },
            { text: 'صفحة مخصصة', link: '/custom-page' },
          ],
        },
      ],
      footer: 'صُنع بواسطة OASPress · بلا أطر عمل على العميل',
      // 界面文案覆写（ui）：内置词表为底（已含阿拉伯语等 17 语种，未收录语言按
      // lang 回落英文），此处键逐个覆盖，缺失键回退内置值。RTL 语言壳层文案按
      // 内置词表呈现，`ui` 可逐项覆写。
      ui: {
        tocHeading: 'محتويات الصفحة',
        pagerPrev: 'السابق',
        pagerNext: 'التالي',
        pagerNavLabel: 'السابق / التالي',
        themeLabel: 'نمط السمة',
        themeAuto: 'حسب النظام',
        themeLight: 'فاتح',
        themeDark: 'داكن',
        versionRelease: 'عرض الإصدارات',
        headingAnchorLabel: 'الرابط إلى هذا القسم',
        backTop: 'العودة إلى الأعلى',
        notFoundTitle: 'الصفحة غير موجودة',
        notFoundText: 'الصفحة غير موجودة أو تم نقلها.',
        backHome: 'العودة إلى الرئيسية',
        home: 'الرئيسية',
        breadcrumbLabel: 'مسار التنقل',
        footerLinksLabel: 'روابط التذييل',
        skipToContent: 'الانتقال إلى المحتوى',
        sidebarNavLabel: 'تنقّل الموقع',
        copy: 'نسخ',
        copyCodeLabel: 'نسخ الشيفرة',
        langSwitchLabel: 'تبديل اللغة',
        searchLabel: 'بحث',
        searchTooltip: 'بحث في المستندات (Ctrl K)',
        searchPrompt: 'اكتب كلمات للبحث في مستندات الموقع',
        searchNoResults: 'لا توجد نتائج لـ «{query}»',
        searchPreparing: 'جارٍ تحضير فهرس البحث، حاول بعد قليل…',
        searchUnavailable: 'البحث متاح فقط في النسخة المبنية (oaspress build / preview)',
        searchLoadFailed: 'تعذّر تحميل البحث، حاول مرة أخرى لاحقًا',
        otherGroup: 'أخرى',
      },
    },
  },
} satisfies DocsConfig
