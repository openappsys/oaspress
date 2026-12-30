/**
 * `<oaspress-demo>` 源码捕获单测：三种开闭形态（独占行 / 同行成对 / 跨行混排）
 * 全部捕获；行内代码与围栏代码块内的标签提及不误认；未闭合块原文放回；
 * 占位符回填（data-source / 内联脚本抽取）行为不变。
 */
import { describe, expect, it } from 'vitest'
import { extractDemoBlocks, restoreDemoBlocks } from '../../packages/oaspress/src/demo-source.js'

describe('独占行形态（经典块级写法，兼容回归）', () => {
  it('开闭各独占一行：attrs / body / 占位符与回填不变', () => {
    const md = [
      '前言段落。',
      '',
      '<oaspress-demo title="按钮示例">',
      '<oas-button>点我</oas-button>',
      '</oaspress-demo>',
      '',
      '后记段落。',
    ].join('\n')
    const { md: out, demos } = extractDemoBlocks(md)
    expect(demos).toHaveLength(1)
    expect(demos[0]!.attrs).toBe('title="按钮示例"')
    expect(demos[0]!.source).toBe('<oas-button>点我</oas-button>')
    expect(out).toContain('<!--oaspress-demo:0-->')
    const html = restoreDemoBlocks(out, demos)
    expect(html).toContain('<oaspress-demo title="按钮示例" data-source=')
    expect(html).toContain('前言段落。')
    expect(html).toContain('后记段落。')
  })

  it('内联脚本抽取（js 默认 / ts 标记）行为不变', () => {
    const md = [
      '<oaspress-demo title="计数">',
      '<p id="c">0</p>',
      '<script>',
      'var n = 0',
      '</script>',
      '</oaspress-demo>',
    ].join('\n')
    const { demos } = extractDemoBlocks(md)
    expect(demos[0]!.scriptSource).toBe('var n = 0')
    expect(demos[0]!.scriptLang).toBe('js')
    expect(demos[0]!.htmlSource).not.toContain('<script')
  })

  it('开标签上的 data-source 残留属性被剥除', () => {
    const md = '<oaspress-demo title="t" data-source="abc">\n<p>x</p>\n</oaspress-demo>'
    const { demos } = extractDemoBlocks(md)
    expect(demos[0]!.attrs).toBe('title="t"')
  })
})

describe('同行成对形态', () => {
  it('前文 + 同行成对 + 后文：示例捕获、行文双向保留', () => {
    const md = '开头说明 <oaspress-demo title="行内"> <p>hi</p> </oaspress-demo> 结尾说明'
    const { md: out, demos } = extractDemoBlocks(md)
    expect(demos).toHaveLength(1)
    expect(demos[0]!.attrs).toBe('title="行内"')
    expect(demos[0]!.source).toBe('<p>hi</p>')
    expect(out).toContain('开头说明')
    expect(out).toContain('结尾说明')
    expect(out).toContain('<!--oaspress-demo:0-->')
    expect(out).not.toContain('<oaspress-demo')
  })

  it('同行成对 + 内联脚本照常抽取', () => {
    const md = '<oaspress-demo title="s"><b>z</b><script>console.log(1)</script></oaspress-demo>'
    const { demos } = extractDemoBlocks(md)
    expect(demos[0]!.scriptSource).toBe('console.log(1)')
    expect(demos[0]!.source).toContain('<b>z</b>')
  })
})

describe('跨行混排形态', () => {
  it('开标签独占行、闭标签跟随末行内容', () => {
    const md = [
      '<oaspress-demo title="混排">',
      '<p>a</p>',
      '<p>b</p> </oaspress-demo>',
      '',
      '后续正文。',
    ].join('\n')
    const { md: out, demos } = extractDemoBlocks(md)
    expect(demos).toHaveLength(1)
    expect(demos[0]!.source).toBe('<p>a</p>\n<p>b</p>')
    expect(out).toContain('后续正文。')
    expect(out).not.toContain('</oaspress-demo>')
  })

  it('开标签跟随行文、闭标签独占行', () => {
    const md = [
      '行文开头 <oaspress-demo title="t">',
      '<p>内容</p>',
      '</oaspress-demo>',
    ].join('\n')
    const { md: out, demos } = extractDemoBlocks(md)
    expect(demos).toHaveLength(1)
    expect(demos[0]!.attrs).toBe('title="t"')
    expect(demos[0]!.source).toBe('<p>内容</p>')
    expect(out).toContain('行文开头')
    expect(out).toContain('<!--oaspress-demo:0-->')
  })

  it('闭标签后的同行行文原样保留', () => {
    const md = '<oaspress-demo>\n<p>x</p>\n</oaspress-demo> 标签后的说明'
    const { md: out, demos } = extractDemoBlocks(md)
    expect(demos).toHaveLength(1)
    expect(out).toContain('标签后的说明')
  })
})

describe('防误认护栏（既有保证不回退）', () => {
  it('行内代码里提及开标签不误认为示例块', () => {
    const md = '用 `<oaspress-demo>` 标签包住示例，闭合写作 `</oaspress-demo>`。'
    const { md: out, demos } = extractDemoBlocks(md)
    expect(demos).toHaveLength(0)
    expect(out).toBe(md)
  })

  it('行内代码提及 + 后文真实示例块：提及不被吞、示例照常捕获', () => {
    const md = [
      '先提一句 `<oaspress-demo>`（行内代码）。',
      '',
      '<oaspress-demo title="真示例">',
      '<p>hello</p>',
      '</oaspress-demo>',
    ].join('\n')
    const { md: out, demos } = extractDemoBlocks(md)
    expect(demos).toHaveLength(1)
    expect(demos[0]!.attrs).toBe('title="真示例"')
    expect(demos[0]!.source).toBe('<p>hello</p>')
    expect(out).toContain('先提一句 `<oaspress-demo>`（行内代码）。')
  })

  it('围栏代码块内的示例写法（独占行）不捕获', () => {
    const md = [
      '```html',
      '<oaspress-demo title="示例写法">',
      '<p>x</p>',
      '</oaspress-demo>',
      '```',
      '',
      '围栏后正文。',
    ].join('\n')
    const { md: out, demos } = extractDemoBlocks(md)
    expect(demos).toHaveLength(0)
    expect(out).toContain('<oaspress-demo title="示例写法">')
    expect(out).toContain('围栏后正文。')
  })

  it('波浪号围栏同样跟踪', () => {
    const md = '~~~\n<oaspress-demo>\n~~~\n'
    const { demos } = extractDemoBlocks(md)
    expect(demos).toHaveLength(0)
  })

  it('示例块 body 内的围栏行不干扰闭标签识别', () => {
    const md = [
      '<oaspress-demo>',
      '<p>a</p>',
      '```',
      '</oaspress-demo> 这个闭标签在围栏里不生效',
      '```',
      '</oaspress-demo>',
    ].join('\n')
    const { demos } = extractDemoBlocks(md)
    expect(demos).toHaveLength(1)
    expect(demos[0]!.source).toContain('这个闭标签在围栏里不生效')
  })

  it('未闭合的行内开标签在文末原样放回（无吞并）', () => {
    const md = '提及 <oaspress-demo title="没闭合"> 但没有闭标签。\n后续段落。'
    const { md: out, demos } = extractDemoBlocks(md)
    expect(demos).toHaveLength(0)
    expect(out).toBe(md)
  })

  it('未闭合的独占行开标签原样放回（旧行为兼容）', () => {
    const md = '<oaspress-demo title="t">\n<p>x</p>\n后续没有闭合'
    const { md: out, demos } = extractDemoBlocks(md)
    expect(demos).toHaveLength(0)
    expect(out).toBe(md)
  })

  it('正文里游离的闭标签原样保留', () => {
    const md = '孤立闭标签 </oaspress-demo> 出现在正文。'
    const { md: out, demos } = extractDemoBlocks(md)
    expect(demos).toHaveLength(0)
    expect(out).toBe(md)
  })

  it('示例块 body 的行内代码里提及闭标签不会提前闭合', () => {
    const md = [
      '<oaspress-demo>',
      '<p>闭标签写作 `</oaspress-demo>` 才生效</p>',
      '</oaspress-demo>',
    ].join('\n')
    const { demos } = extractDemoBlocks(md)
    expect(demos).toHaveLength(1)
    expect(demos[0]!.source).toContain('`</oaspress-demo>`')
  })
})

describe('多示例块与占位符', () => {
  it('同页多个示例按序编号且回填各自 source', () => {
    const md = [
      '<oaspress-demo title="甲">',
      '<p>1</p>',
      '</oaspress-demo>',
      '',
      '中间文字。',
      '',
      '<oaspress-demo title="乙"> <p>2</p> </oaspress-demo>',
    ].join('\n')
    const { md: out, demos } = extractDemoBlocks(md)
    expect(demos).toHaveLength(2)
    expect(out).toContain('<!--oaspress-demo:0-->')
    expect(out).toContain('<!--oaspress-demo:1-->')
    const html = restoreDemoBlocks(out, demos)
    expect(html).toContain('title="甲"')
    expect(html).toContain('title="乙"')
    expect(html.indexOf('title="甲"')).toBeLessThan(html.indexOf('title="乙"'))
  })
})

describe('属性值含 >（引号感知开标签扫描）', () => {
  it('双引号属性值含 >：标签不提前截断，title 完整解析', () => {
    const md = [
      '<oaspress-demo title="查看 <use> 引用">',
      '<p>x</p>',
      '</oaspress-demo>',
    ].join('\n')
    const { md: out, demos } = extractDemoBlocks(md)
    expect(demos).toHaveLength(1)
    expect(demos[0]!.attrs).toBe('title="查看 <use> 引用"')
    expect(demos[0]!.source).toBe('<p>x</p>') // 预览不混入 ` 引用">` 裸文本
    expect(out).toContain('<!--oaspress-demo:0-->')
    const html = restoreDemoBlocks(out, demos)
    expect(html).toContain('title="查看 <use> 引用"')
  })

  it('双引号值含 > 且带内联脚本：data-source 与 JS 页签不丢失', () => {
    const md = [
      '<oaspress-demo title="计数 <b> 加一">',
      '<p id="c">0</p>',
      '<script>console.log(1)</script>',
      '</oaspress-demo>',
    ].join('\n')
    const { demos } = extractDemoBlocks(md)
    expect(demos[0]!.attrs).toBe('title="计数 <b> 加一"')
    expect(demos[0]!.scriptSource).toBe('console.log(1)')
    expect(demos[0]!.htmlSource).toBe('<p id="c">0</p>')
  })

  it('单引号属性值含 >：同行成对形态同样不截断', () => {
    const md = `<oaspress-demo title='前 <em> 后'> <p>hi</p> </oaspress-demo> 尾注`
    const { md: out, demos } = extractDemoBlocks(md)
    expect(demos).toHaveLength(1)
    expect(demos[0]!.attrs).toBe("title='前 <em> 后'")
    expect(demos[0]!.source).toBe('<p>hi</p>')
    expect(out).toContain('尾注')
  })

  it('多属性混排：> 值在首/中/尾位置都完整解析', () => {
    const md = [
      '<oaspress-demo id="a>b" title=\'中>值\' data-x="尾>值">',
      '<p>x</p>',
      '</oaspress-demo>',
    ].join('\n')
    const { demos } = extractDemoBlocks(md)
    expect(demos).toHaveLength(1)
    expect(demos[0]!.attrs).toBe('id="a>b" title=\'中>值\' data-x="尾>值"')
    expect(demos[0]!.source).toBe('<p>x</p>')
  })

  it('属性值含转义引号形态不炸：标签仍在引号外的 > 处闭合', () => {
    const md = [
      '<oaspress-demo title="a \\" b">',
      '<p>x</p>',
      '</oaspress-demo>',
      '',
      "<oaspress-demo title='c \\' d'>",
      '<p>y</p>',
      '</oaspress-demo>',
    ].join('\n')
    const { md: out, demos } = extractDemoBlocks(md)
    expect(demos).toHaveLength(2)
    expect(demos[0]!.attrs).toBe('title="a \\" b"')
    expect(demos[0]!.source).toBe('<p>x</p>')
    expect(demos[1]!.attrs).toBe("title='c \\' d'")
    expect(demos[1]!.source).toBe('<p>y</p>')
    expect(out).toContain('<!--oaspress-demo:0-->')
    expect(out).toContain('<!--oaspress-demo:1-->')
  })

  it('内联 script 属性值含 >：脚本照常抽取且属性不截断', () => {
    const md = [
      '<oaspress-demo>',
      '<script data-tip="a > b">console.log(1)</script>',
      '</oaspress-demo>',
    ].join('\n')
    const { demos } = extractDemoBlocks(md)
    expect(demos[0]!.scriptSource).toBe('console.log(1)')
    expect(demos[0]!.htmlSource).toBe('')
  })

  it('引号未闭合导致行内无引号外 >：整行按未闭合兜底原样放回', () => {
    const md = '<oaspress-demo title="a > b 没有收尾引号\n后续段落。'
    const { md: out, demos } = extractDemoBlocks(md)
    expect(demos).toHaveLength(0)
    expect(out).toBe(md)
  })
})
