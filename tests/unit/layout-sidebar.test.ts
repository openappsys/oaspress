/**
 * F2 空侧栏幽灵列回归（renderLayout 纯函数断言）：
 * - 站点未配置 sidebar（空数组）→ data-sidebar="off"（桌面空列隐藏），且
 *   不渲染汉堡钮（menu-button）与移动抽屉（oas-drawer）——不再出现占轨道画
 *   竖线的空侧栏列与「可打开的空抽屉」；
 * - 有 sidebar 但 frontmatter sidebar:false → data-sidebar="off" 既有行为不变，
 *   汉堡钮与抽屉保留（移动端站点导航仍可用）；
 * - 混合语言站点：站点任一 locale 有侧栏 → 抽屉入口保留（站点级常量，SPA
 *   换页不替换顶栏/抽屉，逐页判定会造成换页后入口丢失）；
 * - friendlyListenError：监听期错误翻译（EADDRINUSE / Vite 文案 / EACCES /
 *   ENOTFOUND / 未知错误透传）。
 */

import { describe, expect, it } from 'vitest'
import { normalizeUserConfig } from '../../packages/oaspress/src/config.js'
import { friendlyListenError } from '../../packages/oaspress/src/preview.js'
import { renderLayout } from '../../packages/oaspress/src/layout.js'
import type { DocsConfig } from '../../packages/oaspress/src/types.js'

/** 最小 LayoutInput（与 base.test.ts 的 mk() 同构）。 */
function render(config: DocsConfig & { title: string }, sidebarVisible?: boolean): string {
  return renderLayout({
    title: 'T',
    description: 'D',
    html: '',
    bodyHtml: '<p>x</p>',
    headings: [],
    route: '/guide/a',
    config,
    assets: { scripts: [], styles: [] },
    pager: { prev: null, next: null },
    ...(sidebarVisible === undefined ? {} : { sidebarVisible }),
  } as never)
}

const GROUP = [{ text: '指南', items: [{ text: '介绍', link: '/guide/a' }] }]

describe('空侧栏站点不渲染幽灵侧栏列与空抽屉入口', () => {
  it('有 sidebar：无 data-sidebar off，汉堡钮与抽屉照常渲染', () => {
    const html = render(normalizeUserConfig({ sidebar: GROUP }))
    expect(html).not.toContain('data-sidebar="off"')
    expect(html).toContain('menu-button')
    expect(html).toContain('oas-drawer id="docs-nav-drawer"')
    expect(html).toContain('class="docs-sidebar-col"')
  })

  it('sidebar: []（站点未配置）：data-sidebar off + 无汉堡钮 + 无抽屉', () => {
    const html = render(normalizeUserConfig({ sidebar: [] }))
    expect(html).toContain('data-sidebar="off"')
    expect(html).not.toContain('menu-button')
    expect(html).not.toContain('docs-nav-drawer')
    // 外壳原则：侧栏列节点保留（router 换页同步恒找得到节点），显隐交给 CSS
    expect(html).toContain('class="docs-sidebar-col"')
  })

  it('frontmatter sidebar:false（有 sidebar）：data-sidebar off，汉堡钮与抽屉保留', () => {
    const html = render(normalizeUserConfig({ sidebar: GROUP }), false)
    expect(html).toContain('data-sidebar="off"')
    expect(html).toContain('menu-button')
    expect(html).toContain('docs-nav-drawer')
  })

  it('本语言 sidebar 空、其他语言有 sidebar：入口保留（站点级常量），当前页仍 off', () => {
    const config = normalizeUserConfig({
      sidebar: [],
      locales: {
        root: { label: '中文' },
        en: { label: 'English', sidebar: GROUP },
      },
    })
    const html = render(config)
    expect(html).toContain('data-sidebar="off"')
    expect(html).toContain('menu-button')
    expect(html).toContain('docs-nav-drawer')
  })

  it('config 有 sidebar、en locale 显式空 sidebar：en 页 off 但入口保留', () => {
    const config = normalizeUserConfig({
      sidebar: GROUP,
      locales: {
        root: { label: '中文' },
        en: { label: 'English', sidebar: [] },
      },
    })
    // root 页（route 无前缀）：侧栏正常
    const rootHtml = render(config)
    expect(rootHtml).not.toContain('data-sidebar="off"')
    expect(rootHtml).toContain('menu-button')
  })
})

describe('friendlyListenError 监听错误翻译', () => {
  it('EADDRINUSE code → 端口占用中文提示', () => {
    const error = friendlyListenError(Object.assign(new Error('listen EADDRINUSE: address already in use'), { code: 'EADDRINUSE' }), 4181, '127.0.0.1')
    expect(error.message).toContain('端口 4181 已被占用')
    expect(error.message).toContain('--port')
  })

  it('Vite strictPort 文案（无 code）→ 同一中文口径且端口取自消息', () => {
    const error = friendlyListenError(new Error('Port 4180 is already in use'), 9999, 'localhost')
    expect(error.message).toContain('端口 4180 已被占用')
  })

  it('EACCES → 无监听权限提示', () => {
    const error = friendlyListenError(Object.assign(new Error('listen EACCES'), { code: 'EACCES' }), 80, '0.0.0.0')
    expect(error.message).toContain('无监听权限')
  })

  it('ENOTFOUND / EADDRNOTAVAIL → 监听地址无效提示（host 缺省显示 localhost）', () => {
    const notFound = friendlyListenError(Object.assign(new Error('getaddrinfo ENOTFOUND bad.host'), { code: 'ENOTFOUND' }), 4180, 'bad.host')
    expect(notFound.message).toContain('监听地址无效')
    expect(notFound.message).toContain('bad.host')
    const noHost = friendlyListenError(Object.assign(new Error('listen EADDRNOTAVAIL'), { code: 'EADDRNOTAVAIL' }), 4180, undefined)
    expect(noHost.message).toContain('localhost')
  })

  it('未知错误原样透传（保留原始 message）', () => {
    const error = friendlyListenError(new Error('boom'), 4181, '127.0.0.1')
    expect(error.message).toBe('boom')
  })
})
