/**
 * 构建收尾：从 katex 发行目录（本包 dependencies 的 `katex`）挑拣站点所需资产，
 * 组装到 `dist/assets/katex/`——只含 `katex.min.css` 与 `fonts/`（CSS 内 font-face
 * 声明按需加载，字体路径相对 `fonts/`，目录结构原样拷贝无需改 CSS）。
 * tsc 只编译 TS 不拷资产；`src/index.ts` 的 publicAssets.from 以 `dist/assets/katex`
 * 为基准（`new URL('./assets/katex', import.meta.url)`）。
 */
import { copyFileSync, cpSync, mkdirSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)

// require 条件解析到 katex 发行入口（dist/katex.js），其所在目录即发行目录
const katexDist = path.dirname(require.resolve('katex'))
const cssSource = path.join(katexDist, 'katex.min.css')
const fontsSource = path.join(katexDist, 'fonts')
for (const p of [cssSource, fontsSource]) {
  if (!existsSync(p)) {
    throw new Error(`copy-assets: katex 发行目录缺少 ${path.basename(p)}（katex: ${katexDist}）`)
  }
}

const targetRoot = path.join(packageRoot, 'dist', 'assets', 'katex')
mkdirSync(path.join(targetRoot, 'fonts'), { recursive: true })
copyFileSync(cssSource, path.join(targetRoot, 'katex.min.css'))
cpSync(fontsSource, path.join(targetRoot, 'fonts'), { recursive: true })
console.log(
  `oaspress-plugin-katex: copied katex.min.css + fonts/ (${katexDist}) → ${path.relative(packageRoot, targetRoot)}`,
)
