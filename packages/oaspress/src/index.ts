/** oaspress 编程接口：类型 + 核心能力导出。 */

export type {
  DocsConfig,
  FooterConfig,
  FooterLink,
  Heading,
  LlmsOptions,
  LocaleOption,
  NavItem,
  PagerLink,
  RenderedPage,
  SidebarGroup,
  SidebarLink,
} from './types.js'
export { loadConfig, type LoadedConfig } from './config.js'
export { buildSite, resolvePaths, routeFromPath, scanContentFiles } from './ssg.js'
export { startDevServer } from './dev.js'
export { startPreviewServer } from './preview.js'
export {
  absolutePageUrl,
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildPageJsonLd,
  buildRobotsTxt,
  buildSitemapXml,
  escapeXml,
  groupLlmsEntries,
  markdownMirrorHref,
  normalizeSiteUrl,
  renderSeoHead,
  stripFrontmatter,
  toJsonLdText,
  type LlmsFullPageEntry,
  type LlmsPageEntry,
  type SeoHeadInput,
} from './seo.js'
export {
  MarkdownPipeline,
  collectLanguages,
  createHighlighterFor,
  escapeHtml,
  parseFrontmatter,
  renderCustomHtmlPage,
  transformContainers,
  type ShikiHighlighter,
} from './markdown.js'
export {
  renderLayout,
  buildAnchorVm,
  buildBreadcrumb,
  type BreadcrumbCrumb,
  buildPager,
  buildSidebarVm,
  relPrefix,
  renderFooter,
} from './layout.js'
export { slugify, SlugAllocator } from './toc.js'
export { extractDemoBlocks, restoreDemoBlocks } from './demo-source.js'
