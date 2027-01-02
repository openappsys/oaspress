/** oaspress 编程接口：类型 + 核心能力导出。 */

export type {
  DocsConfig,
  DocsSpacing,
  EditLinkConfig,
  FeatureItem,
  FooterConfig,
  FooterLink,
  Frontmatter,
  HeadTag,
  Heading,
  HeroAction,
  HeroConfig,
  LlmsOptions,
  LocaleOption,
  MarkdownPipelineConfig,
  MarkdownPipelineOptions,
  NavItem,
  OaspressPlugin,
  PagerLink,
  PagerOverride,
  RenderedPage,
  SidebarGroup,
  SidebarLink,
  SocialLink,
  UiStrings,
  BlogConfig,
  NormalizedBlogConfig,
  OaspressPluginBuildEndContext,
  OaspressPluginContext,
  VersionItem,
  VersionsConfig,
} from './types.js'
export { loadConfig, type LoadedConfig } from './config.js'
export type { ResolvedDocsConfig } from './types.js'
export { baseNoSlash, normalizeBase, stripBase, withBase } from './base.js'
export { normalizeHeadTags, resolvePageMetaExtras } from './page-meta.js'
export {
  applyOutlineFilter,
  applyPagerOverride,
  applyTitleTemplate,
  renderHeadTags,
  renderSocialLinks,
} from './layout.js'
export type { BuildSiteResult, SiteRenderer } from './ssg.js'
export {
  buildSite,
  createSiteRenderer,
  groupRoutesByLocale,
  resolvePaths,
  routeFromPath,
  scanContentFiles,
} from './ssg.js'
export { startDevServer } from './dev.js'
export { startPreviewServer } from './preview.js'
export {
  createLogger,
  startServeServer,
  type ServeLogFormat,
  type ServeLogger,
  type ServeServerHandle,
} from './serve.js'
export { buildSearchIndex, type SearchIndexResult } from './search-index.js'
export { collectDeadLinks, type DeadLinkIssue, type DeadLinksCheckResult } from './dead-links.js'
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
  type LlmsLocaleSection,
  type LlmsPageEntry,
  type SeoHeadInput,
} from './seo.js'
export {
  effectiveDescription,
  effectiveFooter,
  effectiveNav,
  effectiveSidebar,
  effectiveTitle,
  effectiveUiStrings,
  localeForRoute,
  localeHomeRoute,
  localeLink,
  resolveLocales,
  stripLocalePrefix,
  uiStrings,
  type LocaleInfo,
  type ResolvedLocale,
} from './i18n.js'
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
  type BreadcrumbInput,
  buildPager,
  buildSidebarVm,
  buildSidenavItems,
  renderSidebarNav,
  relPrefix,
  renderFooter,
} from './layout.js'
export { slugify, SlugAllocator } from './toc.js'
export { initProject, packageNameFromDir, type InitProjectOptions, type InitProjectResult } from './init.js'
export {
  buildVersionConfigView,
  computeVersionSwitchLinks,
  filterMainContentFiles,
  findMainVersionRouteConflicts,
  isInsideDir,
  localVersionPrefixes,
  normalizeVersions,
  resolveCurrentVersionLabel,
  resolveLocalVersions,
  resolveVersionRoute,
  versionFileRoute,
  versionInnerLink,
  type LocalVersion,
  type VersionMenuEntry,
  type VersionRouteHit,
} from './versions.js'
