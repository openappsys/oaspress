/**
 * 页面级脚本 src「标签边界感知」扫描与改写单测：
 * 真实 script 开标签改写仍生效（引号样式保留）；代码展示文本（转义写法、
 * 实体引号）、HTML 注释、data-src 之类属性名一律不误伤。
 */
import { describe, expect, it } from 'vitest'
import { findScriptSrcMatches, rewriteScriptSrc } from '../../packages/oaspress/src/page-scripts.js'

describe('findScriptSrcMatches', () => {
  it('定位真实 script 开标签的 src（双引号）并给出正确偏移与引号', () => {
    const html = '<p>前文</p><script type="module" src="/assets/scripts/a.ts"></script>'
    const hits = findScriptSrcMatches(html)
    expect(hits).toHaveLength(1)
    expect(hits[0]!.src).toBe('/assets/scripts/a.ts')
    expect(hits[0]!.quote).toBe('"')
    expect(html.slice(hits[0]!.valueStart, hits[0]!.valueEnd)).toBe('"/assets/scripts/a.ts"')
  })

  it('单引号属性同样识别且 quote 正确', () => {
    const html = `<script src='/assets/scripts/b.mjs'></script>`
    const hits = findScriptSrcMatches(html)
    expect(hits).toHaveLength(1)
    expect(hits[0]!.src).toBe('/assets/scripts/b.mjs')
    expect(hits[0]!.quote).toBe("'")
  })

  it('大小写不敏感（<SCRIPT SRC=…> 也识别）', () => {
    const hits = findScriptSrcMatches('<SCRIPT SRC="/a.ts"></SCRIPT>')
    expect(hits).toHaveLength(1)
    expect(hits[0]!.src).toBe('/a.ts')
  })

  it('同一标签多个 src 属性取第一个（HTML 规范首个生效）', () => {
    const hits = findScriptSrcMatches('<script src="/first.ts" data-x="1" src="/second.ts"></script>')
    expect(hits).toHaveLength(1)
    expect(hits[0]!.src).toBe('/first.ts')
  })

  it('data-src 之类属性名不误认（src 前必须有空白）', () => {
    expect(findScriptSrcMatches('<script data-src="/x.ts" type="module"></script>')).toHaveLength(0)
    expect(findScriptSrcMatches('<script type="module" data-src="/x.ts"></script>')).toHaveLength(0)
  })

  it('HTML 注释区间内的 script 写法不识别', () => {
    const html = '<!-- 示例：<script src="/x.ts"></script> -->\n<p>正文</p>'
    expect(findScriptSrcMatches(html)).toHaveLength(0)
  })

  it('开标签前部属性值含 > 时 src 仍命中（引号感知前缀）', () => {
    const from = '/assets/scripts/quoted.ts'
    const to = '../assets/quoted-X9k2.mjs'
    const html = `<script data-x="a>b" src="${from}"></script>`
    const hits = findScriptSrcMatches(html)
    expect(hits).toHaveLength(1)
    expect(hits[0]!.src).toBe(from)
    expect(hits[0]!.quote).toBe('"')
    expect(rewriteScriptSrc(html, from, to)).toBe(`<script data-x="a>b" src="${to}"></script>`)
  })

  it('多标签逐一返回', () => {
    const html = '<script src="/a.ts"></script><script defer src=\'/b.js\'></script>'
    const hits = findScriptSrcMatches(html)
    expect(hits.map((h) => h.src)).toEqual(['/a.ts', '/b.js'])
  })
})

describe('rewriteScriptSrc', () => {
  const FROM = '/assets/scripts/counter.ts'
  const TO = '../assets/counter-DAh3x.mjs'

  it('真实标签 src 改写为产物路径，其余内容原样保留', () => {
    const html = `<p>x</p><script type="module" src="${FROM}"></script>`
    expect(rewriteScriptSrc(html, FROM, TO)).toBe(`<p>x</p><script type="module" src="${TO}"></script>`)
  })

  it('单引号样式保留', () => {
    const html = `<script src='${FROM}'></script>`
    expect(rewriteScriptSrc(html, FROM, TO)).toBe(`<script src='${TO}'></script>`)
  })

  it('转义展示文本（&lt;script src="…"&gt;）不被改写——已知限制第 11 条的修复核心', () => {
    // 页面同时存在真实标签与展示文本（转义尖括号 + 真实引号）
    const html =
      `<script type="module" src="${FROM}"></script>` +
      `<p>写法：<code>&lt;script src="${FROM}"&gt;&lt;/script&gt;</code></p>`
    const out = rewriteScriptSrc(html, FROM, TO)
    expect(out).toContain(`<script type="module" src="${TO}">`)
    expect(out).toContain(`&lt;script src="${FROM}"&gt;`)
    expect(out).not.toContain(`<code>&lt;script src="${TO}"`)
  })

  it('实体引号写法（src=&quot;…&quot;）不被改写', () => {
    const html = `<script src=&quot;${FROM}&quot;></script>`
    expect(rewriteScriptSrc(html, FROM, TO)).toBe(html)
  })

  it('HTML 注释内的 src 不改写', () => {
    const html = `<!-- <script src="${FROM}"></script> -->`
    expect(rewriteScriptSrc(html, FROM, TO)).toBe(html)
  })

  it('未匹配的 src 原样保留', () => {
    const html = `<script src="/other.ts"></script>`
    expect(rewriteScriptSrc(html, FROM, TO)).toBe(html)
  })

  it('同 src 的多个真实标签全部改写，不同 src 不动', () => {
    const html =
      `<script src="${FROM}"></script><script src="/keep.ts"></script><script defer src='${FROM}'></script>`
    const out = rewriteScriptSrc(html, FROM, TO)
    expect(out).toBe(
      `<script src="${TO}"></script><script src="/keep.ts"></script><script defer src='${TO}'></script>`,
    )
  })

  it('无匹配时返回原文（引用相等语义可省拷贝）', () => {
    const html = '<p>没有脚本</p>'
    expect(rewriteScriptSrc(html, FROM, TO)).toBe(html)
  })
})
