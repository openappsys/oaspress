/**
 * md 内联 module script 构建期打包集成单测（buildSite 全管线）：
 * 抽取 → 门禁 → Vite 虚拟入口打包 → 占位回填外链产物。
 */

import { afterAll, describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { buildSite } from '../../packages/oaspress/src/ssg.js'
import { normalizeUserConfig } from '../../packages/oaspress/src/config.js'

const ROOT = mkdtempSync(path.join(tmpdir(), 'oaspress-inline-ssg-'))
afterAll(() => rmSync(ROOT, { recursive: true, force: true }))

function scaffoldSite(name: string, files: Record<string, string>): string {
  const dir = path.join(ROOT, name)
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel)
    mkdirSync(path.dirname(full), { recursive: true })
    writeFileSync(full, content, 'utf8')
  }
  return dir
}

describe('md 内联 module script 构建期打包（buildSite 全管线）', () => {
  it('内联 module script → 外链 hash 产物可执行、classic 内联原样保留', async () => {
    const src = scaffoldSite('inline-ok', {
      'index.md': '---\ntitle: 首页\n---\n\n首页。\n',
      'assets/helper.ts': "export const marker = 'INLINE_OK'\n",
      'guide/page.md': [
        '---',
        'title: 脚本页',
        '---',
        '',
        '正文。',
        '',
        '<script type="module">',
        "import { marker } from '/assets/helper.ts'",
        'window.__oasInline = marker',
        '</script>',
        '',
        '<script>window.__classic = 1</script>',
      ].join('\n'),
    })
    const config = normalizeUserConfig({
      title: 'inline',
      contentDir: src,
      outDir: path.join(src, 'dist'),
      sidebar: [{ text: 'Guide', items: [{ text: '首页', link: '/' }] }],
      search: false,
    })
    const { outDir } = await buildSite({ config, configDir: src })
    const html = readFileSync(path.join(outDir, 'guide/page/index.html'), 'utf8')
    // 占位已回填为外链 module script（页面相对形态，无 base）
    const tagMatch = html.match(/<script type="module" src="([^"]*inlineScript0[^"]*\.js)"/)
    expect(tagMatch, '应回填外链产物 script 标签').toBeTruthy()
    expect(html).not.toContain('oaspress-inline-script:')
    // classic 内联脚本原样保留
    expect(html).toContain('window.__classic = 1')
    // 产物真实存在且含打包后的代码标记
    const rel = tagMatch![1]!.replace(/^\.\.\/\.\.\//, '')
    const built = readFileSync(path.join(outDir, 'guide/page', tagMatch![1]!), 'utf8')
    expect(built).toContain('INLINE_OK')
    expect(existsSync(path.join(outDir, rel))).toBe(true)
  }, 60_000)

  it("barrel 全量导入 '@oas-ui/ui' 门禁拒绝并定位页面", async () => {
    const src = scaffoldSite('inline-gate', {
      'index.md': '---\ntitle: 首页\n---\n\n首页。\n',
      'guide/page.md': [
        '---',
        'title: 门禁页',
        '---',
        '',
        '<script type="module">',
        "import '@oas-ui/ui'",
        '</script>',
      ].join('\n'),
    })
    const config = normalizeUserConfig({
      title: 'inline-gate',
      contentDir: src,
      outDir: path.join(src, 'dist'),
      sidebar: [{ text: 'Guide', items: [{ text: '首页', link: '/' }] }],
      search: false,
    })
    await expect(buildSite({ config, configDir: src })).rejects.toThrow(
      /guide\/page 的内联 module script 包含全量入口导入/,
    )
  }, 60_000)

  it('带 src 的 module script 不抽取——交页面脚本管线改写打包（H3 回归）', async () => {
    const src = scaffoldSite('inline-src-form', {
      'index.md': '---\ntitle: 首页\n---\n\n首页。\n',
      'assets/helper.ts': "export const marker = 'INLINE_OK'\n",
      'guide/page.md': [
        '---',
        'title: src 形态页',
        '---',
        '',
        '<script type="module" src="/assets/helper.ts"></script>',
      ].join('\n'),
    })
    const config = normalizeUserConfig({
      title: 'inline-src-form',
      contentDir: src,
      outDir: path.join(src, 'dist'),
      sidebar: [{ text: 'Guide', items: [{ text: '首页', link: '/' }] }],
      search: false,
    })
    const { outDir } = await buildSite({ config, configDir: src })
    const html = readFileSync(path.join(outDir, 'guide/page/index.html'), 'utf8')
    // src 被页面脚本管线改写为 hash 产物（input 名 pageScriptN 命名，原 src 不丢、无 inlineScript 产物）
    const rewritten = html.match(/<script type="module" src="([^"]*pageScript0[^"]*\.js)"/)
    expect(rewritten, 'src 形态应交页面脚本管线改写').toBeTruthy()
    expect(existsSync(path.join(outDir, 'guide/page', rewritten![1]!))).toBe(true)
    expect(html).not.toContain('/assets/helper.ts"')
    expect(html).not.toContain('inlineScript')
  }, 60_000)
})
