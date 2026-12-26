/**
 * 构建收尾：把包内基线样式拷为 dist/styles.css（tsc 只编译 TS，不拷贝 CSS）。
 * 产物通过 package.json exports 的 "./styles.css" 子路径对外分发；客户端入口
 * 虚拟模块（client-plugin.ts）以 dist/styles.css 为静态导入源。
 */
import { copyFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = path.join(packageRoot, 'src', 'styles', 'base.css')
const target = path.join(packageRoot, 'dist', 'styles.css')

mkdirSync(path.dirname(target), { recursive: true })
copyFileSync(source, target)
console.log(`oaspress: copied ${path.relative(packageRoot, source)} → ${path.relative(packageRoot, target)}`)
