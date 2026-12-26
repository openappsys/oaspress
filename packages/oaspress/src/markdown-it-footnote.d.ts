/**
 * markdown-it-footnote 的最小类型声明：包本体不携带 .d.ts，
 * 这里只描述框架用到的 API 面（`md.use(plugin)` 注册脚注语法）。
 */
declare module 'markdown-it-footnote' {
  import type { MarkdownIt } from 'markdown-it'

  /** 注册脚注语法（`[^1]` 引用 + `[^1]: 内容` 定义），输出结构见插件 README。 */
  export default function footnotePlugin(md: MarkdownIt): void
}
