/**
 * 客户端路由：拦截站内链接 → fetch 目标页 HTML → 只替换内容区并更新 URL
 * （history.pushState），壳层（oas-app-bar / 侧栏导航树 / 主题开关）保持不动。
 *
 * - 前进 / 后退：popstate 按 location.href 重新加载（不 push）
 * - 预取：pointerenter / focusin 委托到站内链接，后台拉取进 LRU 缓存（上限 20 条）
 * - 换页后按原顺序重跑新内容里的 <script>（页内 demo 绑定依赖）
 * - 同步 TOC（oas-anchor items 属性重设即重渲染）、上下页、侧栏 `<oas-sidenav>`
 *   宿主的公开属性（items / label / value / expanded，桌面 + 抽屉两棵，见
 *   syncSideNavs）、title 与 head SEO 元信息
 *   （description / canonical / OG / twitter / JSON-LD）
 * - 换页前派发 oaspress:before-leave（移动抽屉等浮层据此收起）；内容替换完成后
 *   派发 oaspress:navigate（detail.route = 新页 pathname）——插件客户端脚本据此
 *   重扫新内容里的占位并按需初始化（SSR 首载不派发）
 * - dev 内容热更新：refreshCurrentPageAsync 对当前路由原地换内容（不滚动、
 *   不移动焦点、不写 history，保留阅读位置），由 client.ts 的 HMR 事件触发；
 *   路由已不存在 / fetch 失败回退整页刷新
 * - 多语言：同步 `<html lang>` 与 `<html dir>`、侧栏导航树（不同语言的分组文案 /
 *   链接）、顶栏（标题 / 导航链接 / 语言控件与主题开关）、抽屉标题与方向、页脚与回到
 *   顶部 tooltip；语言控件换页后回填当前语言
 * - 过渡：document.startViewTransition 可用且未开启减少动效偏好时包裹 DOM 替换
 * - 兜底：fetch 失败 / 非 200 / 解析不到内容区 → location.href 整页导航；
 *   禁 JS 环境与极旧浏览器保留整页 MPA 行为
 */

import { stripBase } from '../base.js'

/** 缓存条目上限（简单 LRU：命中即刷新为最新，超限淘汰最旧） */
const PREFETCH_LIMIT = 20

/** 页面 HTML 缓存：key 不含 hash */
const cache = new Map<string, string>()

/** 只应用最后一次导航的结果（快速连点 / 导航途中再点的竞态保护） */
let navigationSeq = 0
let currentFetch: AbortController | null = null
let booted = false

/**
 * 已渲染路径（pathname + search）：同页早退判定的基准。
 * popstate 触发时浏览器已先把 location 改成目标 URL，若直接比 location
 * 会把「前进 / 后退换页」误判成同页；只有内容真正被替换后才更新本值。
 */
let renderedPath = typeof location === 'undefined' ? '' : location.pathname + location.search

/** 同一 URL 的在途 HTML 请求（预取与点击并发时复用同一 Promise，只发一次网络请求） */
const inflightFetches = new Map<string, Promise<string | null>>()

/** 缓存代数：内容变更清空缓存时自增，防止在途预取/导航的迟到响应把旧 HTML 重新写回缓存 */
let cacheEpoch = 0

/** 清空全部预取/访问缓存与在途复用表（dev 任意页面内容变更后调用，保证跳转到其它页也拿新 HTML） */
export function invalidatePageCache(): void {
  cacheEpoch++
  cache.clear()
  inflightFetches.clear()
}

/** 缓存 key：origin + pathname + search（hash 不参与） */
function cacheKey(url: URL): string {
  return url.origin + url.pathname + url.search
}

/** 命中缓存并刷新 LRU 顺序 */
function cachedHtml(key: string): string | undefined {
  const html = cache.get(key)
  if (html !== undefined) {
    cache.delete(key)
    cache.set(key, html)
  }
  return html
}

/** 超上限时淘汰最旧条目（Map 保持插入序） */
function trimCache(): void {
  while (cache.size > PREFETCH_LIMIT) {
    const oldest = cache.keys().next()
    if (oldest.done) break
    cache.delete(oldest.value)
  }
}

/** 目标是否像站内页面路由：排除资源类路径（.css / .js / 图片等） */
function isPagePath(url: URL): boolean {
  const pathname = url.pathname
  if (pathname.endsWith('/')) return true
  const last = pathname.slice(pathname.lastIndexOf('/') + 1)
  return !last.includes('.') || last.endsWith('.html')
}

/**
 * 从链接元素解析可路由的站内 URL；不可路由（外链 / hash / 下载 /
 * 新窗口 / 资源路径 / 显式排除）返回 null。
 */
function routableUrlFrom(anchor: HTMLAnchorElement): URL | null {
  const raw = anchor.getAttribute('href') ?? ''
  if (!raw || raw.startsWith('#') || /^(mailto|tel):/i.test(raw)) return null
  if (anchor.hasAttribute('download') || anchor.hasAttribute('data-no-router')) return null
  if (anchor.target && anchor.target !== '_self') return null
  if (/\bexternal\b/.test(anchor.rel)) return null
  let url: URL
  try {
    url = new URL(anchor.href)
  } catch {
    return null
  }
  if (url.origin !== location.origin || !isPagePath(url)) return null
  return url
}

/**
 * 事件 → 链接元素。click / pointerenter 是 composed 事件：shadow DOM 内
 * 链接（如面包屑）在 document 监听里被重定向到宿主元素，closest 找不到，
 * 需沿 composedPath 自外向内找真实链接。
 */
function anchorFromEvent(event: Event): HTMLAnchorElement | null {
  for (const node of event.composedPath()) {
    if (node instanceof Element) {
      const anchor = node.closest('a[href]')
      if (anchor instanceof HTMLAnchorElement) return anchor
    }
  }
  return null
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

interface DocsViewTransition {
  /** 过渡就绪承诺：过渡被跳过（如新的过渡接管）时拒绝 */
  ready?: Promise<void>
  /** 过渡完成承诺：过渡被跳过 / 取消时可能拒绝 */
  finished?: Promise<void>
  /** 主动中止当前过渡（立即结束动画并清理过渡伪树） */
  skipTransition?: () => void
}

interface ViewTransitionHost {
  startViewTransition?: (updateCallback: () => void) => DocsViewTransition
}

/**
 * 当前在途的 ViewTransition（用于快速连续导航时不叠加新过渡）。
 */
let activeViewTransition: DocsViewTransition | null = null

/**
 * DOM 应用代次令牌：每次 withViewTransition 自增。旧导航的 updateCallback 可能
 * 已被 startViewTransition 捕获——skipTransition 只跳过过渡动画，规范不保证
 * 尚未执行的旧 updateCallback 不再运行（浏览器随后仍会调度它）。代次检查保证
 * 「即使旧回调在 skip 后仍被调度执行，也因 gen 已过期变成 no-op」，从根源杜绝
 * 旧页 DOM 覆盖新页（快速连续导航时 URL=B 内容=A 的错位）。
 */
let applyGeneration = 0

function withViewTransition(apply: () => void): void {
  const host = document as Document & ViewTransitionHost
  const gen = ++applyGeneration
  const guardedApply = (): void => {
    // 已被更新的导航取代：旧回调永不覆盖新 DOM
    if (gen !== applyGeneration) return
    apply()
  }
  // 在途过渡干净收尾：主动 skip（动画不再盖住新 DOM）并立即清空在途引用——
  // 旧过渡的 finished 可能迟迟不 settle，不清理会卡住后续导航的过渡分支（自愈）
  const skipActive = (): void => {
    if (activeViewTransition !== null) {
      try {
        activeViewTransition.skipTransition?.()
      } catch {
        /* 过渡已自行结束属正常竞态 */
      }
      activeViewTransition = null
    }
  }
  // 文档隐藏（后台标签 / headless 浏览器）时过渡没有可绘制画面：部分引擎会跳过
  // 过渡并在控制台记一条 InvalidStateError（"Skipped ViewTransition due to
  // document being hidden"）。此时直接替换 DOM——省一次无效过渡调用，也不让
  // 引擎内部噪声进 console 门禁。
  if (
    typeof host.startViewTransition === 'function' &&
    !prefersReducedMotion() &&
    document.visibilityState === 'visible'
  ) {
    skipActive()
    const transition = host.startViewTransition(guardedApply)
    // 快速连续导航会让进行中的过渡被跳过（ready / finished 拒绝，Chrome 提示
    // "Transition was skipped. New ViewTransition started"）：静默兜底，不让
    // 跳过竞态冒成未处理拒绝（pageerror）
    transition.ready?.catch(() => {})
    // 仅在 finished 存在时登记在途（保证必然有清空时机，老引擎缺失时不会永久
    // 卡在「在途」导致后续导航全部绕过过渡）
    if (transition.finished) {
      activeViewTransition = transition
      transition.finished
        .catch(() => {})
        .finally(() => {
          if (activeViewTransition === transition) activeViewTransition = null
        })
    }
  } else {
    // 无 VT API / 减少动效 / 文档隐藏：直接替换 DOM；存在在途过渡时先 skip
    // 干净收尾（隐藏态动画残留不再盖住新 DOM）
    skipActive()
    guardedApply()
  }
}

/** hash → 元素 id（容错解码；slug 为纯 ASCII 时原样通过） */
function hashId(hash: string): string {
  try {
    return decodeURIComponent(hash.slice(1))
  } catch {
    return hash.slice(1)
  }
}

/** 带 hash 滚到目标锚点（scroll-margin-top 由 site.css 处理），否则回页首 */
function scrollToTarget(url: URL): void {
  if (url.hash) {
    const target = document.getElementById(hashId(url.hash))
    if (target) {
      target.scrollIntoView({ behavior: 'instant', block: 'start' })
      return
    }
  }
  window.scrollTo({ top: 0, behavior: 'instant' })
}

/** reviveScripts 的 module script 重求值计数（模块图按 URL 缓存，靠查询串绕过） */
let reviveSeq = 0

/**
 * 重跑新内容里的 <script>：跨文档解析出的 script 不会执行（解析期脚本被禁用），
 * 逐个原位重建为当前文档的 script 节点（复制 type / src / text 等全部属性）。
 * 依文档顺序插入即依序执行（inline classic 同步执行，module 异步补齐）。
 *
 * 外链 module script 特例：模块图按 URL 缓存且顶层代码每个 document 只执行一次，
 * 换页重建同 URL 的 script 不会重复执行——加递增查询串改变模块 key 强制重求值
 * （dev 的 Vite 与静态 preview 服务器都忽略该未知查询参数；classic 外链脚本
 * 本就每次插入都执行，不需要）。
 */
function reviveScripts(container: ParentNode): void {
  for (const old of Array.from(container.querySelectorAll('script'))) {
    const script = document.createElement('script')
    for (const attr of Array.from(old.attributes)) {
      script.setAttribute(attr.name, attr.value)
    }
    const rawSrc = script.getAttribute('src')
    if (script.type === 'module' && rawSrc) {
      script.setAttribute('src', `${rawSrc}${rawSrc.includes('?') ? '&' : '?'}oas-revive=${++reviveSeq}`)
    }
    script.text = old.text
    old.replaceWith(script)
  }
}

/**
 * SPA 换页后同步 head 元信息：description、canonical、hreflang alternates、
 * Open Graph、Twitter card 与 JSON-LD（新页缺失则移除；当前页缺失而新页有则补建）。
 * md 镜像 alternate（type="text/markdown"）的 href 逐页不同，随换页同步重建。
 */
function syncHeadMeta(doc: Document): void {
  const metaKeys: Array<['name' | 'property', string]> = [
    ['name', 'description'],
    ['property', 'og:type'],
    ['property', 'og:site_name'],
    ['property', 'og:title'],
    ['property', 'og:description'],
    ['property', 'og:url'],
    ['property', 'og:image'],
    ['name', 'twitter:card'],
    ['name', 'twitter:image'],
    ['name', 'twitter:title'],
    ['name', 'twitter:description'],
    // robots noindex（404 等不收录页）：正常页新文档缺失即移除，不会残留
    ['name', 'robots'],
  ]
  for (const [attr, key] of metaKeys) {
    const incoming = doc.head.querySelector(`meta[${attr}="${key}"]`)
    const current = document.head.querySelector(`meta[${attr}="${key}"]`)
    if (incoming) {
      const content = incoming.getAttribute('content') ?? ''
      if (current) {
        current.setAttribute('content', content)
      } else {
        const meta = document.createElement('meta')
        meta.setAttribute(attr, key)
        meta.setAttribute('content', content)
        document.head.append(meta)
      }
    } else {
      current?.remove()
    }
  }

  // canonical 与 hreflang alternate 一起按新文档重建（缺失即移除）
  syncLinkRel(doc, 'canonical')
  const incomingHreflangs = doc.head.querySelectorAll('link[rel="alternate"][hreflang]')
  for (const current of Array.from(
    document.head.querySelectorAll('link[rel="alternate"][hreflang]'),
  )) {
    current.remove()
  }
  for (const incoming of Array.from(incomingHreflangs)) {
    const link = document.createElement('link')
    link.setAttribute('rel', 'alternate')
    link.setAttribute('hreflang', incoming.getAttribute('hreflang') ?? '')
    link.setAttribute('href', incoming.getAttribute('href') ?? '')
    document.head.append(link)
  }

  // 每页 markdown 镜像 alternate：href 逐页不同（如 /index.md vs /guide/authoring.md），
  // SPA 换页按新文档重建（新页无镜像如 404 时移除，不残留上一页链接）
  for (const current of Array.from(
    document.head.querySelectorAll('link[rel="alternate"][type="text/markdown"]'),
  )) {
    current.remove()
  }
  for (const incoming of Array.from(
    doc.head.querySelectorAll('link[rel="alternate"][type="text/markdown"]'),
  )) {
    document.head.append(incoming.cloneNode(true))
  }

  const incomingLd = doc.head.querySelector('script[type="application/ld+json"]')
  const currentLd = document.head.querySelector('script[type="application/ld+json"]')
  if (incomingLd) {
    const text = incomingLd.textContent ?? ''
    if (currentLd) currentLd.textContent = text
    else {
      const script = document.createElement('script')
      script.setAttribute('type', 'application/ld+json')
      script.textContent = text
      document.head.append(script)
    }
  } else {
    currentLd?.remove()
  }

  // 自定义 head 标签（data-oas-head）：非 script（meta / link / style 等）随换页
  // 整体替换——先移除当前全部非 script 标记元素，再按新页顺序克隆追加（对
  // meta / link 完全安全；style 经构建期转义无脚本面）。
  // script[data-oas-head] 不动：站点级 script（data-oas-head-config，如统计脚本）
  // 保留首次页面加载的原节点——SPA 换页绝不重复注入 / 重复执行；页级 script
  // （data-oas-head-page）同样仅首次直接打开该页时执行一次，换页后保留不重跑
  //（README 与配置指南写明该安全规则）。
  for (const current of Array.from(document.head.querySelectorAll('[data-oas-head]'))) {
    if (!(current instanceof HTMLScriptElement)) current.remove()
  }
  for (const incoming of Array.from(doc.head.querySelectorAll('[data-oas-head]'))) {
    if (incoming instanceof HTMLScriptElement) continue
    document.head.append(incoming.cloneNode(true))
  }
}

/** 按 rel 同步单个 link 标签（canonical：新页缺失则移除，有则补建/更新）。 */
function syncLinkRel(doc: Document, rel: string): void {
  const incoming = doc.head.querySelector(`link[rel="${rel}"]`)
  const current = document.head.querySelector(`link[rel="${rel}"]`)
  if (incoming) {
    const href = incoming.getAttribute('href') ?? ''
    if (current) current.setAttribute('href', href)
    else {
      const link = document.createElement('link')
      link.setAttribute('rel', rel)
      link.setAttribute('href', href)
      document.head.append(link)
    }
  } else {
    current?.remove()
  }
}

/**
 * 当前站点配置的子路径部署前缀（SSR 写在 `<html data-base>`，空串 = 根路径部署）。
 * 客户端把 location.pathname 剥掉 base 后再做核心路由判断（语言 / 版本前缀解析）。
 */
export function siteBase(): string | undefined {
  const raw = document.documentElement.getAttribute('data-base') ?? ''
  return raw === '' ? undefined : raw
}

/**
 * 当前 pathname → locale key（data-routes 的 key 之外的首段视为 root）。
 * 供语言切换与换页后控件回填使用；单语言站点恒为 'root'。
 * 注意：pathname 若带部署 base 前缀（`/oaspress/en/x`），首段 `oaspress` 不是
 * locale key 会被误判 root——调用方应先 `stripBase` 剥掉 base 再传入。
 */
export function localeKeyFromPathname(pathname: string, keys: string[]): string {
  const first = pathname.split('/').filter(Boolean)[0] ?? ''
  if (first !== '' && first !== 'root' && keys.includes(first)) return first
  return 'root'
}

/** 顶栏 / 页脚 / 回到顶部等壳层件随新文档同步（跨语言换页时文案与链接会不同）。 */
function syncShell(doc: Document): void {
  // 顶栏：heading 等属性 + 全部子节点（导航链接 / 语言控件 / 主题开关）
  const newBar = doc.querySelector('.docs-topbar')
  const currentBar = document.querySelector('.docs-topbar')
  if (newBar && currentBar) {
    for (const attr of Array.from(newBar.attributes)) {
      currentBar.setAttribute(attr.name, attr.value)
    }
    currentBar.replaceChildren(...Array.from(newBar.childNodes))
  }

  // 通高侧栏骨架的品牌链接（仅该骨架渲染）：href 指向当前语言首页、文案随 locale 标题同步。
  // 配置 logo 时品牌区是「img 图标 + span 文字」结构：class（docs-brand-has-logo 标记）
  // 与子节点必须整体随新文档同步——只写 textContent 会把图标节点抹掉。
  // 子节点用 importNode 逐个深拷贝替换（不用 innerHTML，避免解析面）；
  // 未配 logo 时子节点仅一个文本节点，行为与原 textContent 写法一致。
  const newBrand = doc.querySelector('.docs-brand')
  const currentBrand = document.querySelector('.docs-brand')
  if (newBrand instanceof HTMLAnchorElement && currentBrand instanceof HTMLAnchorElement) {
    currentBrand.setAttribute('href', newBrand.getAttribute('href') ?? '')
    currentBrand.setAttribute('class', newBrand.getAttribute('class') ?? 'docs-brand')
    currentBrand.replaceChildren(
      ...Array.from(newBrand.childNodes).map((node) => document.importNode(node, true)),
    )
  }

  // 页脚与「编辑此页 / 最后更新」的换页同步已由 replaceDocument 统一处理
  //（footer 外壳常驻 + replaceWith、page-meta 外壳常驻 + replaceChildren）：
  // syncShell 只负责顶栏 / 品牌链接等壳层件，避免同一节点双写

  // 回到顶部 tooltip
  const newBackTop = doc.querySelector('oas-back-top')
  const currentBackTop = document.querySelector('oas-back-top')
  if (newBackTop && currentBackTop) {
    const tooltip = newBackTop.getAttribute('tooltip') ?? ''
    if (tooltip) currentBackTop.setAttribute('tooltip', tooltip)
  }

  // 搜索弹层（body 级单例，SPA 换页不替换）：空态文案词表随新文档同步；
  // 词表更新后空态文案由搜索模块的 html lang 变化监听按新语言重渲染
  const newSearchStrings = doc.querySelector('oas-command.docs-search-command')?.getAttribute('data-search-strings')
  if (newSearchStrings !== null && newSearchStrings !== undefined) {
    document.querySelector('oas-command.docs-search-command')?.setAttribute('data-search-strings', newSearchStrings)
  }
}

/** 换页后回填壳层控件状态：主题三态控件当前模式、语言控件当前值。 */
function syncShellState(pathname: string): void {
  // 主题模式持久化在 localStorage（主题不属于页面内容）：换页替换顶栏子节点后
  // 按 localStorage 回填（新文档 HTML 里的 value 是构建期缺省值 auto）
  const themeSelect = document.getElementById('docs-theme-select')
  if (themeSelect) {
    let mode = 'auto'
    try {
      const raw = localStorage.getItem('oaspress:theme')
      if (raw === 'auto' || raw === 'light' || raw === 'dark') mode = raw
    } catch {
      // 存储不可用 → 缺省 auto
    }
    themeSelect.setAttribute('value', mode)
  }

  const langSwitch = document.getElementById('docs-lang-switch')
  if (langSwitch) {
    let keys: string[] = []
    try {
      keys = Object.keys(JSON.parse(langSwitch.getAttribute('data-routes') ?? '{}') as object)
    } catch {
      keys = []
    }
    // pathname 先剥掉部署 base 前缀再做语言段判断（data-routes 是核心路由）
    const value = localeKeyFromPathname(stripBase(siteBase(), pathname), keys)
    ;(langSwitch as unknown as { value: string }).value = value
  }
}

/** 读取 `<oas-sidenav>` 宿主的展开集合属性（JSON 字符串数组；非法容错回落空数组）。 */
function readExpandedAttr(el: Element): string[] {
  try {
    const parsed: unknown = JSON.parse(el.getAttribute('expanded') ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}

/**
 * 同步 `<oas-sidenav>` 公开属性（items / label / value / expanded），展开集合取
 * 旧展开 ∪ 新页初始展开（桌面 + 抽屉两棵宿主，靠 data-docs-nav 配对）：
 * - 不替换子节点：组件按公开属性原地增量更新（items 签名未变不重建 DOM，节点
 *   身份保持；value 只移动 aria-current；expanded 只同步开合）；
 * - items / label 来自新页（切语言后文案与链接更新、可读名称跟随 locale）；
 * - 用户手动展开的分组跨页保留，当前页所在分组由新页初始展开态自动带入。
 */
function syncSideNavs(doc: Document): void {
  for (const currentNav of document.querySelectorAll('oas-sidenav[data-docs-nav]')) {
    const key = currentNav.getAttribute('data-docs-nav') ?? ''
    const incoming = doc.querySelector(`oas-sidenav[data-docs-nav="${key}"]`)
    if (incoming === null) continue
    const merged = [...new Set([...readExpandedAttr(currentNav), ...readExpandedAttr(incoming)])]
    const items = incoming.getAttribute('items')
    if (items !== null) currentNav.setAttribute('items', items)
    const label = incoming.getAttribute('label')
    if (label !== null) currentNav.setAttribute('label', label)
    currentNav.setAttribute('value', incoming.getAttribute('value') ?? '')
    currentNav.setAttribute('expanded', JSON.stringify(merged))
    // tree-lines 为站点配置透传属性（sidebarTreeLines），不在同步清单内：换页保留不动
  }
}

/**
 * 用解析出的新文档替换内容区 / 上下页 / TOC，并同步元信息与壳层。
 * 不处理滚动 / 焦点 / 历史记录——由调用方按场景决定（SPA 换页滚动聚焦并
 * pushState；dev 内容热更新全部不动，保留阅读位置）。结构不符返回 null
 * （调用方决定兜底：SPA 换页整页导航，热更新整页刷新）。
 */
function replaceDocument(doc: Document, url: URL): HTMLElement | null {
  const newMain = doc.querySelector<HTMLElement>('main.docs-content')
  const currentMain = document.querySelector('main.docs-content')
  if (!newMain || !currentMain) return null

  // `<html lang>` / `<html dir>` 先行同步：正文里重跑的脚本 / 站点侧文案按新语言取值，
  // 逻辑属性布局（CSS logical properties）随新文档方向翻转
  const incomingLang = doc.documentElement.getAttribute('lang')
  if (incomingLang) document.documentElement.setAttribute('lang', incomingLang)
  const incomingDir = doc.documentElement.getAttribute('dir')
  if (incomingDir) document.documentElement.setAttribute('dir', incomingDir)

  // 跨文档节点插入即被收养：内容里的自定义元素按新文档注册表升级渲染
  currentMain.replaceWith(newMain)
  reviveScripts(newMain)

  const currentPager = document.querySelector('nav.docs-pager')
  const newPager = doc.querySelector('nav.docs-pager')
  if (currentPager && newPager) {
    currentPager.replaceChildren(...Array.from(newPager.childNodes))
  }

  // 页脚外壳常驻（两种页面都存在节点）：整体 replaceWith 换内容与节点，
  // 空壳 ↔ 有内容互切同样安全
  const currentFooter = document.querySelector('footer.docs-footer')
  const newFooter = doc.querySelector('footer.docs-footer')
  if (currentFooter && newFooter) currentFooter.replaceWith(newFooter)

  // 「编辑此页 / 最后更新」：外壳常驻，仅换子节点（空壳 ↔ 有内容互切）
  const currentPageMeta = document.querySelector('.docs-page-meta')
  const newPageMeta = doc.querySelector('.docs-page-meta')
  if (currentPageMeta && newPageMeta) {
    currentPageMeta.replaceChildren(...Array.from(newPageMeta.childNodes))
  }

  // 页级布局状态（body data 属性）逐一同步：新页缺失 → 移除，存在 → 覆写。
  // 只动这四个页级属性，不碰 data-shell-layout / data-lang-switch /
  // data-theme-switch 等站点级属性与运行时状态
  for (const name of ['data-toc', 'data-sidebar', 'data-footer', 'data-layout']) {
    const value = doc.body.getAttribute(name)
    if (value === null) document.body.removeAttribute(name)
    else document.body.setAttribute(name, value)
  }

  const currentToc = document.querySelector('.docs-toc')
  const newToc = doc.querySelector('.docs-toc')
  if (currentToc && newToc) {
    currentToc.replaceChildren(...Array.from(newToc.childNodes))
  }

  // 侧栏 `<oas-sidenav>`（桌面 + 抽屉两棵）随新页同步公开属性：items / label /
  // value / expanded（旧展开集合 ∪ 新页初始集合），组件原地增量更新，见 syncSideNavs
  syncSideNavs(doc)

  // 移动抽屉（body 级单例，SPA 换页不替换）：title（组件升级后吸收宿主 title，
  // 重设属性即更新标题缓存）与 placement（RTL 站点从右滑出）随新文档同步
  const newDrawer = doc.querySelector('#docs-nav-drawer')
  const currentDrawer = document.querySelector('#docs-nav-drawer')
  if (newDrawer && currentDrawer) {
    for (const name of ['title', 'placement']) {
      const incoming = newDrawer.getAttribute(name)
      if (incoming !== null) currentDrawer.setAttribute(name, incoming)
    }
  }

  syncShell(doc)
  syncShellState(url.pathname)

  document.title = doc.title
  syncHeadMeta(doc)
  // 壳层同步完成（折叠按钮标签已拷贝等）：client 据此重刷按钮可见状态
  document.dispatchEvent(new CustomEvent('oaspress:after-swap'))
  // 内容替换完成通知插件客户端脚本：mermaid / chart 等按需渲染插件据此重扫
  // 新占位并初始化（detail.route = 新页 pathname）。SSR 首载不派发（插件保留
  // 各自的首载初始化路径）；dev 内容热更新同样经本函数派发——热更新的新内容
  // 里的占位同样需要初始化。
  document.dispatchEvent(new CustomEvent('oaspress:navigate', { detail: { route: url.pathname } }))
  return newMain
}

/** SPA 换页：替换内容并按导航语义处理滚动（hash 目标或回页首）与焦点（main）。 */
function swapContent(doc: Document, url: URL): void {
  const newMain = replaceDocument(doc, url)
  // 结构不符（异常页 / 非站点 HTML）→ 整页导航兜底
  if (newMain === null) {
    location.href = url.href
    return
  }
  scrollToTarget(url)
  newMain.focus({ preventScroll: true })
}

/**
 * dev 内容热更新：对当前路由重新 fetch（带 cache-bust 查询串绕过 HTTP 缓存与
 * 预取 LRU）并原地替换内容区 / TOC / 上下页 / 壳层文案——不滚动、不移动焦点、
 * 不写 history，保留用户阅读位置。当前路由已不存在（服务端返回 404 → fetch 解出
 * null）或 fetch / 解析失败 → 整页刷新兜底；200 的草稿（noindex）页照常原地热更。
 * 与 navigate 共用 navigationSeq 竞态守卫：热更新途中用户点击链接，导航胜出。
 */
async function refreshCurrentPage(): Promise<void> {
  if (!booted) {
    location.reload()
    return
  }
  const current = new URL(location.href)
  const seq = ++navigationSeq
  currentFetch?.abort()
  const abort = new AbortController()
  currentFetch = abort
  const bustUrl = new URL(current.href)
  bustUrl.searchParams.set('oas-refresh', String(Date.now()))
  const html = await fetchPageHtml(bustUrl, abort.signal)
  if (seq !== navigationSeq) return // 已被更新的导航 / 热更新取代
  if (html === null) {
    location.reload()
    return
  }
  const doc = new DOMParser().parseFromString(html, 'text/html')
  // 200 且内容区存在 = 页面仍在（草稿等 noindex 页同样原地热更）；
  // 真实 404 由 fetchPageHtml 的 null 分支兜底（非 2xx → null → 整页刷新）
  const stillExists = doc.querySelector('main.docs-content') !== null
  if (!stillExists) {
    location.reload()
    return
  }
  if (replaceDocument(doc, current) === null) {
    location.reload()
    return
  }
  // 刷新预取缓存里的当前页，后续 SPA 往返不再拿旧内容
  const key = cacheKey(current)
  cache.delete(key)
  cache.set(key, html)
  trimCache()
}

/** 拉取整页 HTML；失败 / 非 200 返回 null（由调用方决定兜底路径） */
async function fetchPageHtml(url: URL, signal?: AbortSignal): Promise<string | null> {
  try {
    const response = await fetch(url, { headers: { Accept: 'text/html' }, signal: signal ?? null })
    if (!response.ok) return null
    return await response.text()
  } catch {
    return null
  }
}

/**
 * 按 URL 共享在途请求：pointerenter 预取尚未返回时紧接着点击，复用同一网络请求，
 * 不重复 fetch（共享请求不带单次导航的 abort signal，过期结果由 seq 守卫丢弃）。
 */
function fetchHtmlShared(url: URL): Promise<string | null> {
  const key = cacheKey(url)
  const existing = inflightFetches.get(key)
  if (existing) return existing
  const task = fetchPageHtml(url).finally(() => {
    if (inflightFetches.get(key) === task) inflightFetches.delete(key)
  })
  inflightFetches.set(key, task)
  return task
}

async function navigate(url: URL, options: { push: boolean }): Promise<void> {
  // 同页（pathname + search 一致，含 hash 变化）：只更新历史与滚动，不重取；
  // 地址栏已是目标 URL 时不重复 pushState（防御双入口并发触发产生重复历史条目）
  if (url.pathname + url.search === renderedPath) {
    const alreadyAtUrl =
      url.pathname + url.search === location.pathname + location.search && url.hash === location.hash
    if (options.push && !alreadyAtUrl) history.pushState({ oaspress: true }, '', url.href)
    scrollToTarget(url)
    return
  }

  const seq = ++navigationSeq
  const epoch = cacheEpoch
  currentFetch?.abort()
  currentFetch = null

  const key = cacheKey(url)
  let html = cachedHtml(key)
  if (html === undefined) {
    const fetched = await fetchHtmlShared(url)
    if (fetched === null) {
      if (seq !== navigationSeq) return // 期间发起了更新的导航：丢弃本次结果
      location.href = url.href // 网络 / 非 200：整页导航兜底
      return
    }
    if (seq !== navigationSeq) return // 期间发起了更新的导航：丢弃本次结果
    html = fetched
    // 仅缓存代数未变时写入缓存（若期间发生内容变更整表失效，不把旧响应写回）
    if (epoch === cacheEpoch) {
      cache.set(key, html)
      trimCache()
    }
  }

  const doc = new DOMParser().parseFromString(html, 'text/html')
  if (!doc.querySelector('main.docs-content')) {
    location.href = url.href
    return
  }

  try {
    if (options.push) history.pushState({ oaspress: true }, '', url.href)
  } catch {
    location.href = url.href
    return
  }
  // 换页前通知壳层（移动抽屉等浮层据此收起；热更新路径不派发，不打断阅读）
  document.dispatchEvent(new CustomEvent('oaspress:before-leave'))
  withViewTransition(() => swapContent(doc, url))
  // 只在 seq 仍是最新（结果未被丢弃）且走到这里（未被上面的 return 拦截）时更新；
  // swapContent 的结构不符兜底会整页跳转，本值随页面重载自然失效
  renderedPath = url.pathname + url.search
}

/** pointerenter / focusin 预取：不阻塞导航，失败静默（下次悬停可重试，在途请求全局复用） */
function maybePrefetch(anchor: HTMLAnchorElement): void {
  if (!booted) return
  const url = routableUrlFrom(anchor)
  if (!url) return
  const key = cacheKey(url)
  if (cache.has(key) || inflightFetches.has(key)) return
  const epoch = cacheEpoch
  void fetchHtmlShared(url).then((html) => {
    if (html === null || epoch !== cacheEpoch) return
    cache.set(key, html)
    trimCache()
  })
}

function onClick(event: MouseEvent): void {
  if (event.defaultPrevented || event.button !== 0) return
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  const anchor = anchorFromEvent(event)
  if (!anchor) return
  const url = routableUrlFrom(anchor)
  if (!url) return
  event.preventDefault()
  void navigate(url, { push: true })
}

function onPointerEnter(event: PointerEvent): void {
  const anchor = anchorFromEvent(event)
  if (anchor) maybePrefetch(anchor)
}

function onFocusIn(event: FocusEvent): void {
  const anchor = anchorFromEvent(event)
  if (anchor) maybePrefetch(anchor)
}

function onPopState(): void {
  void navigate(new URL(location.href), { push: false })
}

/** 启动路由（幂等）：不支持 pushState 的环境直接跳过，保留整页 MPA */
export function bootRouter(): void {
  if (booted) return
  if (typeof window.history?.pushState !== 'function') return
  booted = true
  history.replaceState({ oaspress: true }, '', location.href)
  renderedPath = location.pathname + location.search
  document.addEventListener('click', onClick, true)
  document.addEventListener('pointerenter', onPointerEnter, true)
  document.addEventListener('focusin', onFocusIn)
  window.addEventListener('popstate', onPopState)
}

/**
 * 供壳层交互（顶栏导航分组下拉 / 语言切换）调用的编程式导航：
 * 路由可用走 SPA 换页，不可路由 / 未启动时回退整页跳转。
 */
export function navigateTo(target: string): void {
  if (!booted) {
    location.href = target
    return
  }
  let url: URL
  try {
    url = new URL(target, location.href)
  } catch {
    location.href = target
    return
  }
  if (url.origin !== location.origin || !isPagePath(url)) {
    location.href = url.href
    return
  }
  void navigate(url, { push: true })
}

/**
 * dev 内容热更新入口（client.ts 的 HMR 事件监听调用）：
 * 当前路由原地换内容，保留滚动位置与焦点；失败回退整页刷新。
 */
export function refreshCurrentPageAsync(): void {
  void refreshCurrentPage()
}
