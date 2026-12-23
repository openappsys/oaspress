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
  locales: {
    'zh-CN': { label: '简体中文' },
  },
} satisfies DocsConfig
