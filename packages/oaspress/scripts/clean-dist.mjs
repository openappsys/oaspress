/** 构建前清空 dist：tsc 只做增量覆盖，不过期旧编译产物（如已删除模块的 dist
 *  残留）会随 files:["dist"] 进入发布 tarball——先清再编，保证发布物与 src 严格一致。 */
import { rmSync } from 'node:fs'

rmSync(new URL('../dist', import.meta.url), { recursive: true, force: true })
console.log('dist 已清空')
