/** oaspress 编程接口：类型 + 核心能力导出。 */

export type {
  DocsConfig,
  Heading,
  LocaleOption,
  NavItem,
  PagerLink,
  RenderedPage,
  SidebarGroup,
  SidebarLink,
} from './types.js'
export { loadConfig, type LoadedConfig } from './config.js'
export { buildSite, resolvePaths, routeFromPath, scanMarkdownFiles } from './ssg.js'
export { startDevServer } from './dev.js'
export { startPreviewServer } from './preview.js'
export {
  MarkdownPipeline,
  collectLanguages,
  createHighlighterFor,
  escapeHtml,
  parseFrontmatter,
  transformContainers,
  type ShikiHighlighter,
} from './markdown.js'
export { renderLayout, buildAnchorVm, buildPager, buildSidebarVm, relPrefix } from './layout.js'
export { slugify, SlugAllocator } from './toc.js'
export { extractDemoBlocks, restoreDemoBlocks } from './demo-source.js'
