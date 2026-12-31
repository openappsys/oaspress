/**
 * oaspress-plugin-chart 单测（纯语法适配层：围栏 JSON → `<oas-chart>` 元素）：
 * - 方言映射：`{ "type"?, "data", "options"? }` → 元素 type / data / options
 *   属性拆分（data / options 为 JSON.stringify 后经属性转义内联，反转义往返
 *   与原值深相等；构建期只转义不解析语义）；
 * - alt 约定 → aria-label（同 mermaid 口径）；未写 alt 不输出 aria-label 属性
 *   （oas-chart 组件按图型走 i18n 内建可及名兜底）；
 * - 非 chart 围栏回落内置 Shiki 代码高亮；
 * - 坏 JSON / 非对象 JSON / 空内容不抛：SSR 输出错误块降级，不产出半残元素；
 * - 多图互不干扰；data / type 缺失照常出元素（组件缺省 line 与内建空态承接）；
 * - 自由键忽略（方言不锁定键集，未知键不进元素属性）；
 * - 映射纯函数 toChartElement 直接覆盖：错误标记不抛、type trim、自由键不透传。
 */

import { beforeAll, describe, expect, it } from 'vitest'
import { createHighlighterFor, MarkdownPipeline, type ShikiHighlighter } from '../../packages/oaspress/src/markdown.js'
import type { DocsConfig } from '../../packages/oaspress/src/types.js'
import { chart } from '../../packages/plugin-chart/src/index.js'
import { toChartElement } from '../../packages/plugin-chart/src/shared.js'

let highlighter: ShikiHighlighter

beforeAll(async () => {
  highlighter = await createHighlighterFor(['text'])
})

/** 挂载 chart() 插件的最小管线，渲染 markdown → 正文 HTML。 */
function render(source: string): string {
  const pipe = new MarkdownPipeline(highlighter, {
    sidebar: [{ text: '指南', items: [{ text: '介绍', link: '/' }] }],
    plugins: [chart()],
  } as DocsConfig)
  return pipe.render(source, '/guide/a', undefined, {}).bodyHtml
}

/**
 * 属性值反转义（markdown-it escapeHtml 转义 & < > " 四字符，
 * &amp; 必须最后替换防止二次解包）→ 原始 JSON 字符串。
 */
function unescapeAttr(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
}

/** 提取全部 `<oas-chart ...>` 开标签。 */
function chartOpenTags(html: string): string[] {
  return html.match(/<oas-chart[^>]*>/g) ?? []
}

/** 提取开标签里的单个属性值（转义形态）；属性不存在返回 null。 */
function attrOf(openTag: string, name: string): string | null {
  const m = new RegExp(`${name}="([^"]*)"`).exec(openTag)
  return m ? m[1]! : null
}

describe('plugin-chart 方言映射（围栏 → <oas-chart> 元素属性拆分）', () => {
  it('type / data / options 拆为元素属性；data / options 转义往返后与原值深相等', () => {
    const fence = {
      type: 'bar',
      data: {
        labels: ['一 <二>', '三"四"&五'],
        series: [{ name: '系列"1"&<2>', data: [1, 2] }],
      },
      options: { label: true },
    }
    const html = render('```chart\n' + JSON.stringify(fence, null, 2) + '\n```')
    const tags = chartOpenTags(html)
    expect(tags).toHaveLength(1)
    // 属性拆分：type 直接透传；data / options 为 stringify 后的转义内联
    expect(attrOf(tags[0]!, 'type')).toBe('bar')
    // 全属性转义：原始 < > " 不得以裸形态出现在属性区（防属性逃逸注入）
    const decodedData = JSON.parse(unescapeAttr(attrOf(tags[0]!, 'data')!)) as unknown
    expect(decodedData).toEqual(fence.data)
    const decodedOptions = JSON.parse(unescapeAttr(attrOf(tags[0]!, 'options')!)) as unknown
    expect(decodedOptions).toEqual(fence.options)
  })

  it('未写 options 不输出 options 属性；未写 type 不输出 type 属性（组件缺省 line 兜底）', () => {
    const html = render(
      '```chart\n{"data":{"labels":["A"],"series":[{"name":"s","data":[1]}]}}\n```',
    )
    const tags = chartOpenTags(html)
    expect(tags).toHaveLength(1)
    expect(attrOf(tags[0]!, 'type')).toBeNull()
    expect(attrOf(tags[0]!, 'options')).toBeNull()
    // data 属性照常输出
    expect(attrOf(tags[0]!, 'data')).not.toBeNull()
  })

  it('自由键忽略：方言不锁定键集，未知键不进元素属性', () => {
    const fence = {
      type: 'pie',
      data: { labels: ['A'], series: [{ name: 's', data: [1] }] },
      extra: '自由键',
      plugins: { anything: true },
    }
    const html = render('```chart\n' + JSON.stringify(fence) + '\n```')
    const tags = chartOpenTags(html)
    expect(tags).toHaveLength(1)
    expect(html).not.toContain('extra')
    expect(html).not.toContain('自由键')
  })

  it('data 缺失照常输出元素（无 data 属性，oas-chart 组件内建空态承接）', () => {
    const html = render('```chart\n{"type":"bar"}\n```')
    const tags = chartOpenTags(html)
    expect(tags).toHaveLength(1)
    expect(attrOf(tags[0]!, 'data')).toBeNull()
    expect(attrOf(tags[0]!, 'type')).toBe('bar')
  })
})

describe('plugin-chart alt 约定 → aria-label', () => {
  it('alt → aria-label；未写 alt 不输出 aria-label（组件按图型 i18n 内建可及名兜底）', () => {
    const html = render(
      '```chart alt="季度营收"\n{"type":"bar","data":{"labels":["A"],"series":[{"name":"s","data":[1]}]}}\n```\n\n' +
        '```chart\n{"type":"line","data":{"labels":["B"],"series":[{"name":"s","data":[2]}]}}\n```',
    )
    expect(html).toContain('aria-label="季度营收"')
    // 只有写了 alt 的那张图带 aria-label（另一张由组件内建缺省名兜底）
    expect((html.match(/aria-label=/g) ?? []).length).toBe(1)
    expect(chartOpenTags(html)).toHaveLength(2)
  })
})

describe('plugin-chart 非 chart 围栏回落', () => {
  it('非 chart 围栏回落内置 Shiki 代码高亮（不产生 oas-chart 元素）', () => {
    const html = render('```ts\nconst x = 1\n```\n\n```chart\n{"type":"bar","data":{"labels":["A"],"series":[{"name":"s","data":[1]}]}}\n```')
    // ts 围栏走代码高亮
    expect(html).toContain('<pre')
    expect(html).toContain('const')
    // chart 围栏照常出元素
    expect(chartOpenTags(html)).toHaveLength(1)
    // ts 围栏未被 chart 管线吞掉：高亮块先于元素出现
    expect(html.indexOf('<pre')).toBeLessThan(html.indexOf('<oas-chart'))
  })

  it('纯非 chart 页面零 chart 元素', () => {
    const html = render('```json\n{"a":1}\n```')
    expect(html).not.toContain('<oas-chart')
  })
})

describe('plugin-chart 坏 JSON 降级（错误块，不抛不产出半残元素）', () => {
  it('坏 JSON 不抛：输出错误块降级，不产出 oas-chart 元素', () => {
    const bad = '{"type": "bar",,}'
    let html: string | undefined
    expect(() => {
      html = render('before\n\n```chart\n' + bad + '\n```\n\nafter\n')
    }).not.toThrow()
    expect(html).toContain('before')
    expect(html).toContain('after')
    // 错误块降级（d2 插件同款口径：pre.oaspress-chart-error + data 标记）
    expect(html).toContain('oaspress-chart-error')
    expect(chartOpenTags(html)).toHaveLength(0)
    // 错误信息含可读定位（JSON 字样），且源码不裸奔（经转义落盘）
    expect(html).toContain('JSON')
  })

  it('非对象 JSON（数组 / 标量）与空内容同走错误块', () => {
    for (const bad of ['[1,2]', '"x"', '']) {
      const html = render('```chart\n' + bad + '\n```')
      expect(html).toContain('oaspress-chart-error')
      expect(chartOpenTags(html)).toHaveLength(0)
    }
  })
})

describe('plugin-chart 多图', () => {
  it('多图互不干扰：独立元素、各自属性往返一致', () => {
    const bar = { type: 'bar', data: { labels: ['A'], series: [{ name: 's1', data: [1] }] } }
    const line = {
      type: 'line',
      data: { labels: ['B'], series: [{ name: 's2', data: [2] }] },
      options: { label: true },
    }
    const html = render(
      '```chart\n' + JSON.stringify(bar) + '\n```\n\n```chart\n' + JSON.stringify(line) + '\n```',
    )
    const tags = chartOpenTags(html)
    expect(tags).toHaveLength(2)
    expect(JSON.parse(unescapeAttr(attrOf(tags[0]!, 'data')!))).toEqual(bar.data)
    expect(JSON.parse(unescapeAttr(attrOf(tags[1]!, 'data')!))).toEqual(line.data)
    expect(JSON.parse(unescapeAttr(attrOf(tags[1]!, 'options')!))).toEqual(line.options)
    expect(attrOf(tags[0]!, 'options')).toBeNull()
  })
})

describe('toChartElement 纯函数（shared.ts）', () => {
  it('错误结果不抛且带可读错误；type trim；非字符串 type / 非对象 data、options 不透传', () => {
    // parse 失败 → ok:false（不抛）
    const bad = toChartElement('{"a":')
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.error).toContain('JSON')
    // 非对象 → ok:false
    expect(toChartElement('[1,2]').ok).toBe(false)
    expect(toChartElement('"x"').ok).toBe(false)
    expect(toChartElement('').ok).toBe(false)
    // 成功路径：type trim；自由键不出现在任何属性
    const ok = toChartElement('{"type":" bar ","data":{"labels":["A"]},"x":1}')
    expect(ok.ok).toBe(true)
    if (ok.ok) {
      expect(ok.spec.type).toBe('bar')
      expect(JSON.parse(ok.spec.dataAttr!)).toEqual({ labels: ['A'] })
      expect(ok.spec.optionsAttr).toBeNull()
    }
    // 非字符串 type / 非对象 data、options → 不透传（null，组件缺省兜底）
    const loose = toChartElement('{"type":123,"data":"no","options":true}')
    expect(loose.ok).toBe(true)
    if (loose.ok) {
      expect(loose.spec.type).toBeNull()
      expect(loose.spec.dataAttr).toBeNull()
      expect(loose.spec.optionsAttr).toBeNull()
    }
  })
})
