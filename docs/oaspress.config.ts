/**
 * oaspress 示例站配置。
 * 注意：配置由 Node 原生 TypeScript 加载，只使用可擦除类型语法。
 */
import type { DocsConfig } from 'oaspress'

export default {
  title: 'OASPress',
  description: '原生、框架无关的文档站框架示例站点',
  // 示例占位站点根：部署时替换为真实域名（影响 canonical / og:url / sitemap / llms 链接）
  siteUrl: 'https://docs.example.com',
  lang: 'zh-CN',
  // 站点 favicon（public/ 下的静态资源，构建期原样复制进 dist）
  favicon: '/favicon.svg',
  // 站内搜索（Pagefind 静态索引）：默认开启，显式写出以便演示；false 则跳过索引并隐藏搜索入口
  search: true,
  // 版本标识：顶栏导航后、搜索前渲染版本徽标；外链自动 target=_blank rel=noopener
  version: { text: 'v0.1.0', href: 'https://github.com/openappsys/oas-ui/releases' },
  // 社交分享图（public/ 下的静态资源）：写入每页 og:image / twitter:image，
  // twitter:card 升级 summary_large_image；有 siteUrl 时站内相对路径转绝对 URL
  ogImage: '/og-image.png',
  nav: [
    { text: '首页', link: '/' },
    { text: '组件演示', link: '/components/demo' },
  ],
  sidebar: [
    { text: '指南', items: [{ text: '介绍', link: '/' }] },
    {
      text: '示例',
      items: [
        { text: '组件演示', link: '/components/demo' },
        { text: '自定义页面', link: '/custom-page' },
      ],
    },
  ],
  footer: {
    text: 'oaspress 示例站 · 客户端零框架',
    links: [{ text: '组件演示', link: '/components/demo' }],
  },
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
        { text: 'Component demo', link: '/components/demo' },
      ],
      sidebar: [
        { text: 'Guide', items: [{ text: 'Introduction', link: '/' }] },
        { text: 'Examples', items: [{ text: 'Component demo', link: '/components/demo' }] },
      ],
      footer: {
        text: 'OASPress example · zero framework runtime',
        links: [{ text: 'Component demo', link: '/components/demo' }],
      },
    },
    // RTL 演示：不写 dir，html dir 由 lang 'ar' 自动推导为 rtl
    //（链接只指向该语言真实存在的页面，避免死链）
    ar: {
      label: 'العربية',
      lang: 'ar',
      description: 'موقع توضيحي لإطار عمل مواقع التوثيق الأصيل المستقل عن الأطر',
      nav: [{ text: 'الرئيسية', link: '/' }],
      sidebar: [{ text: 'الدليل', items: [{ text: 'مقدمة', link: '/' }] }],
      footer: {
        text: 'موقع OASPress التوضيحي · بلا أطر عمل على العميل',
      },
    },
  },
} satisfies DocsConfig
