/**
 * frontmatter 解析与 markdown 管线单测：YAML 解析、白名单归一（布尔/数字/区间/
 * 三形态 pager/head 元组清洗）、容器嵌套与代码围栏交互、code-group、GitHub 式
 * 提示块、任务列表、未知语言回退。共享 highlighter 在文件级 beforeAll 建一次。
 */

import { beforeAll, describe, expect, it } from 'vitest'
import { parseFrontmatter, MarkdownPipeline, createHighlighterFor, type ShikiHighlighter } from '../../packages/oaspress/src/markdown.js'
import { normalizeUserConfig } from '../../packages/oaspress/src/config.js'
import type { DocsConfig } from '../../packages/oaspress/src/types.js'

/** 合法最小站点配置。 */
const siteConfig: DocsConfig = normalizeUserConfig({
  sidebar: [{ text: '指南', items: [{ text: '介绍', link: '/' }] }],
})

let highlighter: ShikiHighlighter

beforeAll(async () => {
  highlighter = await createHighlighterFor(['text', 'ts'])
})

/* ── parseFrontmatter：YAML 解析与白名单归一 ─────────────────── */

describe('parseFrontmatter：YAML 形态', () => {
  it('多行 YAML 数组（head 元组列表）解析为结构化数组', () => {
    const source = `---
title: 演示
head:
  - - meta
    - name: keywords
      content: a, b
  - - script
    - src: /demo.js
---

正文`
    const { data, body } = parseFrontmatter(source)
    expect(data.title).toBe('演示')
    expect(data.head).toEqual([
      ['meta', { name: 'keywords', content: 'a, b' }],
      ['script', { src: '/demo.js' }],
    ])
    expect(body.trim()).toBe('正文')
  })

  it('多行 YAML 对象（hero 嵌套）解析为对象字段', () => {
    const source = `---
layout: home
hero:
  name: 组件库
  text: 文档站
  actions:
    - text: 开始
      link: /guide/start
    - text: 无效项
---
`
    const { data } = parseFrontmatter(source)
    expect(data.layout).toBe('home')
    expect(data.hero).toEqual({
      name: '组件库',
      text: '文档站',
      actions: [{ text: '开始', link: '/guide/start' }],
    })
  })

  it('YAML 语法错误抛中文错误并带原因', () => {
    const source = `---
title: [未闭合
---
`
    expect(() => parseFrontmatter(source)).toThrowError(/Frontmatter YAML 解析失败/)
  })

  it('非映射 frontmatter（数组 / 标量）抛中文错误', () => {
    expect(() => parseFrontmatter('---\n- a\n- b\n---\n正文')).toThrowError(/键值映射/)
    expect(() => parseFrontmatter('---\njust-a-string\n---\n正文')).toThrowError(/键值映射/)
  })

  it('无 frontmatter 时原样返回 body、data 为空对象', () => {
    const source = '# 直接正文\n\n没有 frontmatter。'
    const { data, body } = parseFrontmatter(source)
    expect(data).toEqual({})
    expect(body).toBe(source)
  })
})

describe('parseFrontmatter：布尔与 outline 归一', () => {
  it('sidebar: false 与 footer: false 收下为显式关闭', () => {
    const { data } = parseFrontmatter('---\nsidebar: false\nfooter: false\n---\n')
    expect(data.sidebar).toBe(false)
    expect(data.footer).toBe(false)
  })

  it('outline: false 与 outline: true 收下', () => {
    expect(parseFrontmatter('---\noutline: false\n---\n').data.outline).toBe(false)
    expect(parseFrontmatter('---\noutline: true\n---\n').data.outline).toBe(true)
  })

  it('outline 数字（单层级）与区间 [2,3] 收下', () => {
    expect(parseFrontmatter('---\noutline: 3\n---\n').data.outline).toBe(3)
    expect(parseFrontmatter('---\noutline: [2, 3]\n---\n').data.outline).toEqual([2, 3])
  })

  it('outline 区间 min>max 归一忽略（undefined）', () => {
    expect(parseFrontmatter('---\noutline: [3, 2]\n---\n').data.outline).toBeUndefined()
  })

  it('titleTemplate: false 与空字符串保留（只显示页面标题两种写法）', () => {
    expect(parseFrontmatter('---\ntitleTemplate: false\n---\n').data.titleTemplate).toBe(false)
    expect(parseFrontmatter("---\ntitleTemplate: ''\n---\n").data.titleTemplate).toBe('')
  })

  it('prev/next 三形态归一：false / 字符串 / 对象；非法类型忽略', () => {
    expect(parseFrontmatter('---\nprev: false\nnext: /other\n---\n').data).toMatchObject({
      prev: false,
      next: '/other',
    })
    expect(
      parseFrontmatter('---\nprev:\n  text: 上一章\n  link: /a\nnext:\n  link: /b\n---\n').data,
    ).toMatchObject({ prev: { text: '上一章', link: '/a' }, next: { link: '/b' } })
    expect(parseFrontmatter('---\nprev: 123\nnext: true\n---\n').data.prev).toBeUndefined()
    expect(parseFrontmatter('---\nnext: true\n---\n').data.next).toBeUndefined()
  })

  it('head 元组清洗：script 允许、base 拒绝、非法属性名丢弃', () => {
    const { data } = parseFrontmatter(`---
head:
  - - script
    - src: /ok.js
  - - base
    - href: https://evil.example.com/
  - - meta
    - name: a
      bad attr name: drop
---
`)
    expect(data.head).toEqual([
      ['script', { src: '/ok.js' }],
      ['meta', { name: 'a' }],
    ])
  })
})

/* ── MarkdownPipeline：容器 / 代码组 / 提示块 / 任务列表 ───────── */

describe('MarkdownPipeline：容器与代码围栏', () => {
  it('代码围栏内的 ::: 原样保留为代码内容，不被当作容器标记', () => {
    const pipeline = new MarkdownPipeline(highlighter, siteConfig)
    const page = pipeline.render('```text\n::: tip 不是容器\n```', '/demo')
    expect(page.bodyHtml).toContain('::: tip 不是容器')
    expect(page.bodyHtml).not.toContain('<oas-alert')
  })

  it('同 3 冒号内外层栈式嵌套：HTML 开闭顺序正确', () => {
    const pipeline = new MarkdownPipeline(highlighter, siteConfig)
    const page = pipeline.render(
      '::: tip 外层\n::: warning 内层\n内部内容\n:::\n外层剩余\n:::',
      '/demo',
    )
    const html = page.bodyHtml
    const firstOpen = html.indexOf('<oas-alert type="info"')
    const secondOpen = html.indexOf('<oas-alert type="warning"')
    const firstClose = html.indexOf('</oas-alert>')
    const secondClose = html.lastIndexOf('</oas-alert>')
    expect(firstOpen).toBeGreaterThanOrEqual(0)
    expect(secondOpen).toBeGreaterThan(firstOpen)
    expect(firstClose).toBeGreaterThan(secondOpen)
    expect(secondClose).toBeGreaterThan(firstClose)
    expect(html).toContain('内部内容')
    expect(html).toContain('外层剩余')
  })

  it('无空行闭标记不黏进段落（::: 正确断开前一段落）', () => {
    const pipeline = new MarkdownPipeline(highlighter, siteConfig)
    const page = pipeline.render('::: tip 提示\n内容段落\n:::', '/demo')
    const html = page.bodyHtml
    expect(html).toContain('<oas-alert type="info" title="提示">')
    expect(html).toContain('</oas-alert>')
    // 闭标记不得出现在段落 <p> 内部
    expect(html).not.toMatch(/<p>[^<]*:::/)
  })

  it('code-group 三个围栏映射为 oas-tabs 面板，[标签] 剥离且不进代码 meta', () => {
    const pipeline = new MarkdownPipeline(highlighter, siteConfig)
    const page = pipeline.render(
      '::: code-group\n```ts [安装]\nconst a = 1\n```\n```js [使用]\nconst b = 2\n```\n```text [说明]\nplain\n```\n:::',
      '/demo',
    )
    const html = page.bodyHtml
    expect(html).toContain('<oas-tabs class="docs-code-group"')
    expect((html.match(/<oas-tab-panel /g) ?? []).length).toBe(3)
    expect(html).toContain('label="安装"')
    expect(html).toContain('label="使用"')
    expect(html).toContain('label="说明"')
    // [安装] 标签不得再出现在代码块语言 meta（data-lang）或代码内容里
    expect(html).toContain('data-lang="typescript"')
    expect(html).not.toMatch(/data-lang="[^"]*\[/)
    expect(html).not.toContain('[安装]')
  })
})

describe('MarkdownPipeline：GitHub 式提示块', () => {
  it('五种标记映射：NOTE→info、TIP→success、IMPORTANT/WARNING→warning、CAUTION→error', () => {
    const pipeline = new MarkdownPipeline(highlighter, siteConfig)
    const page = pipeline.render(
      [
        '> [!NOTE] 内容 n',
        '> [!TIP] 内容 t',
        '> [!IMPORTANT] 内容 i',
        '> [!WARNING] 内容 w',
        '> [!CAUTION] 内容 c',
      ].join('\n\n'),
      '/demo',
    )
    const html = page.bodyHtml
    expect(html).toContain('<oas-alert type="info"')
    expect(html).toContain('<oas-alert type="success"')
    expect((html.match(/type="warning"/g) ?? []).length).toBe(2)
    expect(html).toContain('<oas-alert type="error"')
    expect(html).not.toContain('<blockquote>')
  })

  it('缺省标题用各类型默认值，同行自定义标题覆盖', () => {
    const pipeline = new MarkdownPipeline(highlighter, siteConfig)
    const page = pipeline.render('> [!NOTE]\n> 只有标记\n\n> [!WARNING] 自定义标题\n> 正文', '/demo')
    const html = page.bodyHtml
    expect(html).toContain('title="Note"')
    expect(html).toContain('title="自定义标题"')
    expect(html).toContain('只有标记')
  })

  it('普通 blockquote（无标记）保持原生 blockquote 不变', () => {
    const pipeline = new MarkdownPipeline(highlighter, siteConfig)
    const page = pipeline.render('> 这是一段普通引用', '/demo')
    expect(page.bodyHtml).toContain('<blockquote>')
    expect(page.bodyHtml).not.toContain('<oas-alert')
  })
})

describe('MarkdownPipeline：任务列表', () => {
  it('zh-CN locale：已完成/未完成 aria-label 与 disabled checked 属性', () => {
    const pipeline = new MarkdownPipeline(highlighter, siteConfig)
    const locale = { key: 'root', prefix: '', label: '中文', lang: 'zh-CN', dir: 'ltr' as const }
    const page = pipeline.render('- [x] 已办事项\n- [ ] 待办事项', '/demo', locale)
    const html = page.bodyHtml
    expect(html).toContain('aria-label="已完成"')
    expect(html).toContain('aria-label="未完成"')
    expect(html).toMatch(/type="checkbox" class="docs-task-checkbox" disabled checked/)
    expect(html).toContain('docs-task-item')
    expect(html).toContain('docs-task-list')
  })

  it('en locale：Completed / Incomplete aria-label', () => {
    const pipeline = new MarkdownPipeline(highlighter, siteConfig)
    const locale = { key: 'root', prefix: '', label: 'English', lang: 'en', dir: 'ltr' as const }
    const page = pipeline.render('- [x] done item\n- [ ] todo item', '/demo', locale)
    const html = page.bodyHtml
    expect(html).toContain('aria-label="Completed"')
    expect(html).toContain('aria-label="Incomplete"')
  })
})

describe('MarkdownPipeline：容器嵌套深度封顶', () => {
  it('400 层深嵌套不栈溢出：不抛错、最里层正文保留、层数受 maxNesting 封顶', () => {
    const pipeline = new MarkdownPipeline(highlighter, siteConfig)
    const depth = 400
    const source = '::: tip\n'.repeat(depth) + 'DEEP_NEST_INNER_TEXT_MARK\n' + ':::\n'.repeat(depth)
    let html = ''
    expect(() => {
      html = pipeline.render(source, '/demo').bodyHtml
    }).not.toThrow()
    expect(html.length).toBeGreaterThan(0)
    // 超出 maxNesting（markdown-it 缺省 100）的容器按普通文本降级，正文不吞
    expect(html).toContain('DEEP_NEST_INNER_TEXT_MARK')
    // 封顶生效：0..99 层正常渲染为容器（100 个），更深层降级为段落文本
    expect((html.match(/<oas-alert/g) ?? []).length).toBe(100)
  })

  it('5 层正常嵌套不受封顶影响（5 个 oas-alert 全部渲染）', () => {
    const pipeline = new MarkdownPipeline(highlighter, siteConfig)
    const depth = 5
    const source = '::: tip\n'.repeat(depth) + '普通嵌套正文\n' + ':::\n'.repeat(depth)
    const html = pipeline.render(source, '/demo').bodyHtml
    expect((html.match(/<oas-alert/g) ?? []).length).toBe(depth)
    expect(html).toContain('普通嵌套正文')
  })
})

describe('MarkdownPipeline：代码块回退', () => {
  it('未知语言回退纯文本 docs-code-plain，语言名进 data-lang', () => {
    const pipeline = new MarkdownPipeline(highlighter, siteConfig)
    const page = pipeline.render('```not-a-real-lang\nconst x = 1\n```', '/demo')
    const html = page.bodyHtml
    expect(html).toContain('<pre class="docs-code-plain"><code>')
    expect(html).toContain('data-lang="not-a-real-lang"')
    expect(html).not.toContain('class="line"')
  })
})

describe('MarkdownPipeline：标题自定义锚点 {#custom-id}', () => {
  it('基本：行尾 {#custom-id} 剥壳并直接用该 id（不再自动 slug），TOC 文本不含后缀', () => {
    const pipeline = new MarkdownPipeline(highlighter, siteConfig)
    const page = pipeline.render('## 安装 {#install}\n\n正文', '/demo')
    const html = page.bodyHtml
    expect(html).toContain('<h2 id="install">')
    expect(html).toContain('安装')
    expect(html).not.toContain('{#install}')
    expect(page.headings).toEqual([{ level: 2, text: '安装', slug: 'install' }])
    // 标题锚点链接指向自定义 id
    expect(html).toContain('href="#install"')
  })

  it('中文 id：剥壳后原样使用（不做 slugify 变形）', () => {
    const pipeline = new MarkdownPipeline(highlighter, siteConfig)
    const page = pipeline.render('## 快速上手 {#快速开始-guide}\n\n正文', '/demo')
    expect(page.bodyHtml).toContain('<h2 id="快速开始-guide">')
    expect(page.headings[0]?.slug).toBe('快速开始-guide')
  })

  it('与普通花括号共存：只有行尾 {#...} 形态生效，行中 {x} 原样保留', () => {
    const pipeline = new MarkdownPipeline(highlighter, siteConfig)
    const page = pipeline.render('## 配置 {a} 与 {b} 尾部 {#cfg}\n\n正文', '/demo')
    const html = page.bodyHtml
    expect(html).toContain('<h2 id="cfg">')
    expect(html).toContain('{a}')
    expect(html).toContain('{b}')
    expect(html).not.toContain('{#cfg}')
    expect(page.headings[0]?.text).toBe('配置 {a} 与 {b} 尾部')
  })

  it('正文段落行尾 {#x} 不受影响（只认标题行）', () => {
    const pipeline = new MarkdownPipeline(highlighter, siteConfig)
    const page = pipeline.render('普通段落 {#not-a-heading}\n', '/demo')
    expect(page.bodyHtml).toContain('{#not-a-heading}')
    expect(page.headings).toEqual([])
  })

  it('重复自定义 id 沿用既有去重后缀语义：第二个得 dup-1', () => {
    const pipeline = new MarkdownPipeline(highlighter, siteConfig)
    const page = pipeline.render('## 一 {#dup}\n\n## 二 {#dup}\n', '/demo')
    const html = page.bodyHtml
    expect(html).toContain('<h2 id="dup">')
    expect(html).toContain('<h2 id="dup-1">')
  })

  it('自定义 id 与自动 slug 同名冲突同样去重', () => {
    const pipeline = new MarkdownPipeline(highlighter, siteConfig)
    // 前一标题自动 slug 为「指南」，后一标题自定义 id 与之冲突
    const page = pipeline.render('## 指南\n\n## 其他 {#指南}\n', '/demo')
    const html = page.bodyHtml
    expect(html).toContain('<h2 id="指南">')
    expect(html).toContain('<h2 id="指南-1">')
  })

  it('无后缀行为零变化：普通标题仍自动 slug', () => {
    const pipeline = new MarkdownPipeline(highlighter, siteConfig)
    const page = pipeline.render('## 安装指南\n', '/demo')
    expect(page.bodyHtml).toContain('<h2 id="安装指南">')
  })

  it('空 id（{#}）不生效：整段原样保留，不剥壳不吞文本', () => {
    const pipeline = new MarkdownPipeline(highlighter, siteConfig)
    const page = pipeline.render('## 标题 {#}\n', '/demo')
    expect(page.bodyHtml).toContain('{#}')
    expect(page.bodyHtml).toContain('标题')
  })

  it('frontmatter title 缺省时仍取剥壳后的首个 h1 文本', () => {
    const pipeline = new MarkdownPipeline(highlighter, siteConfig)
    const page = pipeline.render('# 使用手册 {#manual}\n\n正文', '/demo')
    expect(page.title).toBe('使用手册')
  })
})

describe('MarkdownPipeline：表格 th scope 语义', () => {
  const TABLE = '| A | B |\n| --- | --- |\n| 1 | 2 |\n'

  it('th_open 统一输出 scope="col"（读屏列语义增强）', () => {
    const pipeline = new MarkdownPipeline(highlighter, siteConfig)
    const page = pipeline.render(TABLE, '/demo')
    const html = page.bodyHtml
    expect(html).toContain('<th scope="col">A</th>')
    expect(html).toContain('<th scope="col">B</th>')
    expect((html.match(/scope="col"/g) ?? []).length).toBe(2)
  })

  it('已有 scope 属性不覆盖（内置规则先查后写，用户钩子仍可覆写）', () => {
    const pipeline = new MarkdownPipeline(highlighter, {
      ...siteConfig,
      markdown: {
        config(md) {
          md.core.ruler.push('custom_th_scope', (state) => {
            for (const token of state.tokens) {
              if (token.type === 'th_open') token.attrSet('scope', 'row')
            }
          })
        },
      },
    })
    const page = pipeline.render(TABLE, '/demo')
    const html = page.bodyHtml
    expect((html.match(/scope="row"/g) ?? []).length).toBe(2)
    expect(html).not.toContain('scope="col"')
  })
})
