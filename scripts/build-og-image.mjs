#!/usr/bin/env node
/**
 * OG 分享图生成脚本：按品牌版式（1200×630）用 Playwright Chromium 截图产出
 * `docs/public/og-image.jpg`。
 *
 * - 版式：深蓝渐变背景 + 左上角品牌图标（docs/public/logo.svg 内联 SVG）与品牌名、
 *   两行大标题、副文本、三枚特性胶囊、右下角域名；
 * - 内联 SVG 直接嵌 HTML（不经 data URI 转义或 file:// 加载，避免资源拦截）；
 * - 输出路径默认 `docs/public/og-image.jpg`，可用第一个命令行参数覆盖；
 * - 等待 document.fonts.ready 后截图，保证中文文本按最终字体渲染。
 *
 * 用法：node scripts/build-og-image.mjs [输出路径]
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const LOGO_PATH = path.join(ROOT, 'docs', 'public', 'logo.svg')
const OUT_PATH = path.resolve(process.argv[2] ?? path.join(ROOT, 'docs', 'public', 'og-image.jpg'))

const require = createRequire(path.join(ROOT, 'package.json'))
const { chromium } = require('@playwright/test')

/** 逐行版式 CSS（与品牌参考版式逐属性一致）。 */
const STYLE_CSS = [
  '* { box-sizing:border-box; }',
  'body { margin:0; width:1200px; height:630px; overflow:hidden; background:linear-gradient(135deg, #0b1220 0%, #1d395e 100%); font-family:"Inter","Segoe UI","Microsoft YaHei","PingFang SC",sans-serif; position:relative; }',
  '.icon-wrap { position:absolute; left:96px; top:101px; width:72px; height:72px; border-radius:22px; box-shadow:0 0 42px rgba(92,130,255,0.32); }',
  '.brand { position:absolute; left:190px; top:106px; font-size:48px; font-weight:700; line-height:1.2; color:#f5f8ff; letter-spacing:-0.3px; }',
  '.h1 { position:absolute; left:96px; top:196px; font-size:76px; font-weight:700; line-height:1.2; color:#f5f8ff; letter-spacing:0px; }',
  '.h2 { position:absolute; left:96px; top:283px; font-size:76px; font-weight:700; line-height:1.2; color:#7ea6ff; letter-spacing:0px; }',
  '.sub { position:absolute; left:96px; top:408px; font-size:30.9px; font-weight:400; line-height:1.2; color:#c3d3ee; }',
  '.pills { position:absolute; left:96px; top:478px; display:flex; gap:14px; }',
  '.pill { height:50px; border-radius:999px; border:1px solid rgba(125,160,240,0.30); background:rgba(110,145,235,0.10); color:#dce7fb; font-size:22px; font-weight:400; display:flex; align-items:center; justify-content:center; }',
  '.url { position:absolute; right:96px; top:525px; font-size:27px; color:#8fa4c8; line-height:1.2; }',
].join('\n')

/** 组装整页 HTML：logo.svg 内容内联为 <svg>（去掉 svg 外的换行差异不影响渲染）。 */
function buildHtml() {
  const logoSvg = fs.readFileSync(LOGO_PATH, 'utf8').trim()
  const iconInline =
    '<svg style="width:72px;height:72px;display:block;border-radius:22px"' +
    logoSvg.slice('<svg'.length)
  return [
    '<!doctype html><html><head><meta charset="utf-8"><style>',
    STYLE_CSS,
    '</style></head><body>',
    '  <div class="icon-wrap">' + iconInline + '</div>',
    '  <div class="brand">OASPress</div>',
    '  <div class="h1">原生、框架无关的</div>',
    '  <div class="h2">内容站框架</div>',
    '  <div class="sub">Markdown 进、静态 HTML 出，客户端零框架运行时</div>',
    '  <div class="pills"><div class="pill" style="width:236px">Web Components</div><div class="pill" style="width:156px">构建期高亮</div><div class="pill" style="width:112px">多语言</div></div>',
    '  <div class="url">oaspress.dev</div>',
    '</body></html>',
  ].join('\n')
}

async function main() {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })
    await page.setContent(buildHtml(), { waitUntil: 'load' })
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: OUT_PATH, type: "jpeg", quality: 85, width: 1200, height: 630 })
    console.log('[build-og-image] 已生成：' + OUT_PATH)
  } finally {
    await browser.close()
  }
}

main().catch((error) => {
  console.error('[build-og-image] 生成失败：', error)
  process.exitCode = 1
})
