/// <reference types="vite/client" />
/**
 * 文档站客户端运行时入口：载入主题 token 与壳层基线组件，接上壳层交互
 * （主题切换、语言切换、侧栏导航）与客户端路由（SPA 式换页）。零框架，
 * 仅原生自定义元素。
 *
 * 启动方式：本模块只导出幂等的 `bootDocsClient()`，不在模块顶层自启——
 * 由框架的客户端入口虚拟模块在页面加载时显式调用（见 client-plugin.ts）；
 * 高级站点可用自定义入口 `assets/client.ts` 导入同一函数并自行编排
 * （`import { bootDocsClient } from 'oaspress/client'`）。
 *
 * 首屏分包纪律：静态依赖只保留壳层视觉必需件（theme token / app-bar /
 * sidenav / anchor / breadcrumb），其余组件按需加载（lazy-components.ts）。
 */

// 壳层视觉必需件：SSR 直出 DOM 依赖这些组件升级接管（sidenav / app-bar），
// 目录（anchor）与面包屑（breadcrumb）缺位即首帧视觉抖动，保持静态导入
import '@oas-ui/ui/navigation/app-bar'
import '@oas-ui/ui/navigation/anchor'
import '@oas-ui/ui/navigation/breadcrumb'
import '@oas-ui/ui/navigation/sidenav'
import '@oas-ui/theme'
import { defineDocsDemoElement } from './demo-element.js'
import { bootRouter, invalidatePageCache, localeKeyFromPathname, navigateTo, refreshCurrentPageAsync, siteBase } from './router.js'
import { stripBase, withBase } from '../base.js'
import { bootSearch, resetSearchIndex } from './search.js'
import { MOON_ICON_SVG, SUN_ICON_SVG } from '../theme-icons.js'
import {
  ensureContentComponents,
  ensureDrawer,
  loadBackTopOnDemand,
  prefetchCommandOnIdle,
  preloadDrawerForViewport,
  registerShellIcons,
} from './lazy-components.js'

/* ── 主题三态（跟随系统 auto / 浅色 light / 深色 dark）────────────
 *
 * - 持久化 localStorage `oaspress:theme`（值 auto | light | dark；历史
 *   'dark' / 'light' 存储值与三态值一致，自然兼容）；无存储或非法值视为 auto。
 * - dark 类应用：dark 恒加、light 恒去、auto 按系统偏好
 *   matchMedia('(prefers-color-scheme: dark)')；首帧由 layout 内联 THEME_BOOT
 *   防闪烁，客户端启动后接管。
 * - 仅 auto 态响应系统偏好变化（监听常驻，回调按当前存储值判定）。
 */

type ThemeMode = 'auto' | 'light' | 'dark'

const THEME_KEY = 'oaspress:theme'
const THEME_MODES: readonly ThemeMode[] = ['auto', 'light', 'dark']

function themeMode(): ThemeMode {
  try {
    const raw = localStorage.getItem(THEME_KEY)
    return THEME_MODES.includes(raw as ThemeMode) ? (raw as ThemeMode) : 'auto'
  } catch {
    // 存储不可用时回退 auto（仅本次会话跟随系统）
    return 'auto'
  }
}

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)')

function applyDarkClass(mode: ThemeMode): void {
  document.documentElement.classList.toggle('dark', mode === 'dark' || (mode === 'auto' && darkQuery.matches))
}

function applyThemeMode(mode: ThemeMode): void {
  applyDarkClass(mode)
  try {
    localStorage.setItem(THEME_KEY, mode)
  } catch {
    // 存储不可用时静默降级（仅本次会话生效）
  }
  syncThemeIconControl()
}

/** 顶栏主题控件回填当前模式（客户端启动与 SPA 换页后调用；构建期 HTML 只给缺省值）。 */
function syncThemeControl(): void {
  document.getElementById('docs-theme-select')?.setAttribute('value', themeMode())
  syncThemeIconControl()
}

/**
 * 主题图标控件同步（`themeSwitch: 'icon'` 外观；非 icon 外观找不到节点时安全空跑）：
 * - 宿主 oas-dropdown 的 value 回填当前模式（打开菜单即勾选当前项）；
 * - 触发器按钮内 SVG 按当前深浅换成太阳 / 月亮（内容变化才写入，避免无意义重排）；
 * - 触发器 title 带当前模式名称（`基础标签（当前模式）`），基础标签取 data-base-label。
 */
function syncThemeIconControl(): void {
  const mode = themeMode()
  const dark = document.documentElement.classList.contains('dark')
  const icon = dark ? MOON_ICON_SVG : SUN_ICON_SVG
  const iconKey = dark ? 'dark' : 'light'
  for (const dropdown of document.querySelectorAll('.docs-theme-icon-dropdown')) {
    dropdown.setAttribute('value', mode)
    const trigger = dropdown.querySelector('.docs-theme-icon-trigger')
    if (!(trigger instanceof HTMLElement)) continue
    if (trigger.dataset.themeIcon !== iconKey) {
      trigger.dataset.themeIcon = iconKey
      trigger.innerHTML = icon
    }
    let currentLabel = ''
    try {
      const items = JSON.parse(dropdown.getAttribute('items') ?? '[]') as Array<{ label?: unknown; value?: unknown }>
      const hit = Array.isArray(items) ? items.find((item) => item?.value === mode) : undefined
      if (typeof hit?.label === 'string') currentLabel = hit.label
    } catch {
      currentLabel = ''
    }
    const baseLabel = dropdown.getAttribute('data-base-label') ?? trigger.getAttribute('aria-label') ?? ''
    if (baseLabel !== '') {
      trigger.setAttribute('title', currentLabel !== '' ? `${baseLabel} · ${currentLabel}` : baseLabel)
    }
  }
}

/**
 * 语言图标控件同步（`langSwitch: 'icon'` 外观；非 icon 外观安全空跑）：
 * 按当前路由与宿主 data-routes 回填下拉 value（打开菜单即勾选当前语言）。
 */
function syncLangIconControl(): void {
  for (const dropdown of document.querySelectorAll('.docs-lang-icon-dropdown')) {
    let keys: string[] = []
    try {
      keys = Object.keys(JSON.parse(dropdown.getAttribute('data-routes') ?? '{}') as object)
    } catch {
      keys = []
    }
    // pathname 先剥掉部署 base 前缀再做语言段判断（data-routes 是核心路由）
    dropdown.setAttribute('value', localeKeyFromPathname(stripBase(siteBase(), location.pathname), keys))
  }
}

/**
 * 版本切换下拉同步（配置 `versions` 的站点；未配置安全空跑）：
 * SPA 换页整体替换顶栏子节点后，新文档 HTML 已带服务端预算好的宿主 value 与
 * 触发器文字，这里按当前 pathname 重算归属版本做一致性兜底——归属判定与 SSR
 * 同口径：先剥语言段（data-version-locales），语言内路径首段命中本地版本 prefix
 * （data-version-prefixes，仅作成员集合用）→ 在菜单 items 里按「目标 URL 属于
 * 该版本命名空间」匹配勾选项（prefix 清单与菜单下标无对应关系，外链项排在前
 * 面时按位次推算会错位指向外链）；否则当前主版本项（第 0 项）勾选。
 * 宿主 value 与触发器文字变化才写入。
 */
function syncVersionDropdown(): void {
  for (const dropdown of document.querySelectorAll('.docs-version-dropdown')) {
    let items: Array<{ label?: unknown; value?: unknown }> = []
    let prefixes: string[] = []
    let localeKeys: string[] = []
    try {
      const parsed: unknown = JSON.parse(dropdown.getAttribute('items') ?? '[]')
      if (Array.isArray(parsed)) items = parsed as Array<{ label?: unknown; value?: unknown }>
    } catch {
      items = []
    }
    try {
      const parsed: unknown = JSON.parse(dropdown.getAttribute('data-version-prefixes') ?? '[]')
      if (Array.isArray(parsed)) prefixes = parsed.filter((v): v is string => typeof v === 'string')
    } catch {
      prefixes = []
    }
    try {
      const parsed: unknown = JSON.parse(dropdown.getAttribute('data-version-locales') ?? '[]')
      if (Array.isArray(parsed)) localeKeys = parsed.filter((v): v is string => typeof v === 'string')
    } catch {
      localeKeys = []
    }
    if (items.length === 0) continue
    // pathname 先剥掉部署 base 前缀再做核心路由归属判断（菜单 items 与版本
    // prefixes 都是核心路由命名空间，SSR 与客户端同口径）
    const segs = stripBase(siteBase(), location.pathname).split('/').filter(Boolean)
    let rest = segs
    if (segs.length > 0 && localeKeys.includes(segs[0]!)) rest = segs.slice(1)
    // prefixes 仅作成员集合用（与菜单下标无对应关系）：当前路径属于某本地版本
    // 命名空间时，在 items 中按目标 URL 命名空间匹配菜单项下标（去 query/hash
    // 后拆段，排除外链项）；未命中任何本地版本 → 当前主版本项（下标 0）
    let index = 0
    if (rest.length > 0 && prefixes.includes(rest[0]!)) {
      const vp = rest[0]!
      const found = items.findIndex((item) => {
        if (typeof item.value !== 'string' || item.value === '' || !item.value.startsWith('/')) {
          return false
        }
        const path = item.value.split(/[?#]/, 1)[0]!
        const parts = path.split('/').filter(Boolean)
        const innerParts =
          parts.length > 0 && localeKeys.includes(parts[0]!) ? parts.slice(1) : parts
        return innerParts[0] === vp
      })
      index = found >= 0 ? found : 0
    }
    const hit = items[index]
    if (hit === undefined || typeof hit.value !== 'string' || hit.value === '') continue
    if (dropdown.getAttribute('value') !== hit.value) dropdown.setAttribute('value', hit.value)
    const trigger = dropdown.querySelector('.docs-version-trigger')
    if (trigger !== null && typeof hit.label === 'string' && trigger.textContent !== hit.label) {
      trigger.textContent = hit.label
    }
  }
}

/** 当前 html lang → 界面文案（与框架 layout 词表口径一致；未知语言回落英文）。 */
interface ClientStrings {
  copy: string
  copied: string
  copyFailed: string
}

const CLIENT_STRINGS: Record<string, ClientStrings> = {
  zh: { copy: '复制', copied: '已复制', copyFailed: '复制失败' },
  en: { copy: 'Copy', copied: 'Copied', copyFailed: 'Copy failed' },
}

function clientStrings(): ClientStrings {
  const lang = document.documentElement.lang.trim()
  if (lang in CLIENT_STRINGS) return CLIENT_STRINGS[lang]!
  const base = lang.split('-')[0] ?? ''
  if (base in CLIENT_STRINGS) return CLIENT_STRINGS[base]!
  return CLIENT_STRINGS.en!
}

/** 语言切换：目标语言存在当前页的翻译则前缀互换 SPA 换页，否则跳目标语言首页。 */
function switchLocale(targetKey: string): void {
  // 两种外观（文字下拉 oas-select / 图标下拉 oas-dropdown）宿主都带 data-lang-switcher
  const host = document.querySelector('[data-lang-switcher]')
  let routes: Record<string, string[]> = {}
  try {
    routes = JSON.parse(host?.getAttribute('data-routes') ?? '{}') as Record<string, string[]>
  } catch {
    routes = {}
  }
  const keys = Object.keys(routes)
  // pathname 先剥掉部署 base 前缀再做语言前缀互换（data-routes 是核心路由），
  // 目标核心路由最后统一套回 base 前缀交给路由
  const base = siteBase()
  const corePathname = stripBase(base, location.pathname)
  const currentKey = localeKeyFromPathname(corePathname, keys)
  if (targetKey === currentKey) return

  // 去掉当前语言前缀得到语言内路由（root 无前缀；/en → /）
  const prefix = currentKey === 'root' ? '' : `/${currentKey}`
  const inner =
    corePathname === prefix
      ? '/'
      : corePathname.startsWith(prefix + '/')
        ? corePathname.slice(prefix.length)
        : corePathname

  const list = routes[targetKey] ?? []
  let target = targetKey === 'root' ? inner : `/${targetKey}${inner === '/' ? '' : inner}`
  if (!list.includes(target)) {
    // 目标语言没有该页的翻译 → 跳目标语言首页
    target = targetKey === 'root' ? '/' : `/${targetKey}`
  }
  navigateTo(withBase(base, target))
}

/**
 * 顶栏控件（主题三态 / 语言切换）走 document 级事件委托：
 * 跨语言 SPA 换页会整体替换顶栏子节点，直接绑定会随旧元素一起失效。
 * oas-change 为 composed 事件，按 target id 分发。
 */
function bootShellControls(): void {
  document.addEventListener('oas-change', (event) => {
    const target = event.target
    if (!(target instanceof Element)) return
    if (target.id === 'docs-theme-select') {
      const detail = (event as CustomEvent<{ value?: unknown }>).detail
      const mode = detail?.value
      if (mode === 'auto' || mode === 'light' || mode === 'dark') applyThemeMode(mode)
    } else if (target.id === 'docs-lang-switch') {
      const detail = (event as CustomEvent<{ value?: unknown }>).detail
      const key = typeof detail?.value === 'string' ? detail.value : ''
      if (key !== '') switchLocale(key)
    }
  })
  // 图标外观（oas-dropdown）的选中同样走 oas-select（composed），按宿主类名分发；
  // 与导航分组下拉（.docs-nav-dropdown）类名互不重叠
  document.addEventListener('oas-select', (event) => {
    const target = event.target
    if (!(target instanceof Element)) return
    const value = (event as CustomEvent<{ value?: unknown }>).detail?.value
    if (target.matches('oas-dropdown.docs-theme-icon-dropdown')) {
      if (value === 'auto' || value === 'light' || value === 'dark') applyThemeMode(value)
    } else if (target.matches('oas-dropdown.docs-lang-icon-dropdown')) {
      if (typeof value === 'string' && value !== '') switchLocale(value)
    } else if (target.matches('oas-dropdown.docs-version-dropdown')) {
      // 版本切换下拉：item value = 服务端预算好的目标地址（核心路由，与客户端
      // syncVersionDropdown 同一命名空间）。站内路由套回部署 base 前缀走 SPA 换页，
      // 外链新窗口打开（键盘 Enter 与鼠标点击同路径，避免锚点默认行为双开标签）
      if (typeof value === 'string' && value !== '') {
        if (/^https?:/i.test(value)) window.open(value, '_blank', 'noopener,noreferrer')
        else if (value.startsWith('/')) navigateTo(withBase(siteBase(), value))
      }
    }
  })
  // SPA 换页（含语言切换）整体替换顶栏子节点：新换入的控件按当前状态回填
  //（新文档 HTML 里主题值恒为构建期缺省 auto，语言控件值由路由推出，版本下拉
  // 按路由重算归属版本兜底）；
  // 新内容区里的内容组件（tabs / code / alert / collapsible / button 等）按
  // DOM 实际出现情况按需加载升级（dev 内容热更新同样经 replaceDocument 派发本事件）
  document.addEventListener('oaspress:after-swap', () => {
    syncThemeControl()
    syncLangIconControl()
    syncVersionDropdown()
    void ensureContentComponents(document)
  })
  // 初始主题模式与语言控件回填（静态 HTML 不预知客户端主题偏好）
  syncThemeControl()
  syncLangIconControl()
  syncVersionDropdown()
  // auto 态跟随系统偏好变化（dark / light 固定态不响应）；监听常驻，回调按当前存储值判定
  darkQuery.addEventListener('change', () => {
    if (themeMode() === 'auto') {
      applyDarkClass('auto')
      syncThemeIconControl()
    }
  })
}

/* ── 侧栏导航（oas-sidenav 组件自治） ─────────────────────
 *
 * 桌面 `<oas-sidenav id="docs-nav-desktop">` 与抽屉内的
 * `<oas-sidenav data-docs-nav="drawer">` 由 `@oas-ui/ui/navigation/sidenav`
 * 组件接管：分组开合（aria-expanded ↔ 面板 inert）、当前页高亮（value 属性
 * 增量同步 aria-current）、可读名称全部由组件自身处理，客户端不再插手；
 * 叶子 <a> 的鼠标点击仍由 router 的捕获监听拦截做 SPA，键盘 Enter / 中键 /
 * 新标签是原生锚点行为。
 */

/* ── 移动端抽屉（≤768px） ─────────────────────────────────
 *
 * 桌面侧栏列整体隐藏（基线样式 styles.css），导航由 body 末尾的 oas-drawer 单例承担：
 * - 顶栏汉堡钮（oas-menu-toggle）开合 visible 属性；
 * - 抽屉 visible 属性变化（组件内 Esc / 遮罩 / ✕ 关闭自动移除）→ 回写顶栏
 *   menu-open（单一数据源：开与关都经 MutationObserver 观察同一属性）；
 * - SPA 换页前（router 派发 oaspress:before-leave）收起抽屉。
 * 抽屉是 body 级单例（SPA 换页不替换），观察一次即可。
 */
function bootMobileDrawer(): void {
  const drawer = () => document.getElementById('docs-nav-drawer')
  const appbar = () => document.querySelector('.docs-topbar')

  const syncMenuOpen = (): void => {
    appbar()?.toggleAttribute('menu-open', drawer()?.hasAttribute('visible') ?? false)
  }
  const closeDrawer = (): void => {
    drawer()?.removeAttribute('visible')
  }

  document.addEventListener('oas-menu-toggle', () => {
    const d = drawer()
    if (d === null) return
    // 抽屉组件按需加载：关闭方向直接移除属性；打开方向先等组件升级再写
    // visible（首次点击即使 chunk 尚未加载完也不允许漏开）
    if (d.hasAttribute('visible')) {
      d.removeAttribute('visible')
      return
    }
    void ensureDrawer().then(() => {
      // 等待期间状态可能已被其他路径改变（如 SPA 换页前收起），按最新状态开
      const current = drawer()
      if (current !== null && !current.hasAttribute('visible')) current.setAttribute('visible', '')
    })
  })
  // 组件在 Esc / 遮罩点击 / ✕ 自移除 visible → 回写顶栏 menu-open
  const d = drawer()
  if (d !== null) {
    new MutationObserver(syncMenuOpen).observe(d, { attributes: true, attributeFilter: ['visible'] })
  }
  // SPA 换页前收起抽屉（换页后新内容不被浮层盖住）
  document.addEventListener('oaspress:before-leave', closeDrawer)
}

/** 写剪贴板：优先 async clipboard，非安全上下文降级 execCommand。 */
async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // 权限 / 非安全上下文 → 走降级
    }
  }
  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.append(textarea)
    textarea.select()
    const ok = document.execCommand('copy')
    textarea.remove()
    return ok
  } catch {
    return false
  }
}

/** 复制按钮可见反馈：文案切换（复制 → 已复制 / 复制失败），1.6s 后还原。 */
const COPY_FEEDBACK_MS = 1600

async function copyCodeBlock(button: HTMLButtonElement): Promise<void> {
  const pending = Number(button.dataset.copyTimer ?? '')
  if (Number.isInteger(pending)) window.clearTimeout(pending)

  const strings = clientStrings()
  const code = button.closest('.docs-code-block')?.querySelector('pre code')
  const ok = await copyText(code?.textContent ?? '')
  button.textContent = ok ? strings.copied : strings.copyFailed
  button.classList.toggle('copied', ok)
  button.dataset.copyTimer = String(
    window.setTimeout(() => {
      button.textContent = strings.copy
      button.classList.remove('copied')
      delete button.dataset.copyTimer
    }, COPY_FEEDBACK_MS),
  )
}

/**
 * 代码块复制：document 级事件委托，SPA 换页后对新内容同样生效
 * （按钮是构建期写进静态 HTML 的原生 button，无组件升级时序问题）。
 */
function bootCodeCopy(): void {
  document.addEventListener('click', (event) => {
    const target = event.target
    if (!(target instanceof Element)) return
    const button = target.closest('.docs-code-copy')
    if (!(button instanceof HTMLButtonElement)) return
    void copyCodeBlock(button)
  })
}

/** 启动状态标记（幂等：防重复绑定事件 / 重复注册元素）。 */
let booted = false

/**
 * 文档站客户端启动（幂等，可重复调用）：完成组件按需注册、壳层交互接线、
 * 路由与搜索启动、场景化懒加载调度；最后按首屏 DOM 实际出现情况升级内容组件。
 * 首屏静态依赖（theme / app-bar / sidenav / anchor / breadcrumb）在模块加载期
 * 已就绪，本函数不阻塞首帧绘制（module script defer，DOMContentLoaded 前执行）。
 */
export async function bootDocsClient(): Promise<void> {
  if (booted) return
  booted = true
  registerShellIcons()
  defineDocsDemoElement()
  bootRouter()
  bootShellControls()
  bootMobileDrawer()
  bootCodeCopy()
  bootSearch()
  bootNavDropdowns()
  bootDevContentHotReload()
  // 场景化懒加载：视口断点预加载抽屉、滚动/空闲加载回到顶部、空闲预取搜索弹层
  //（各函数内部自带幂等与竞态保护；动态 import 不进首屏静态依赖图，空闲预取
  // 只优化首次点击延迟，不计入首屏阻断）
  preloadDrawerForViewport()
  loadBackTopOnDemand()
  prefetchCommandOnIdle()
  // 首屏内容组件（alert / collapsible / tabs / code / button / dropdown / select）
  // 按 DOM 实际出现情况加载升级；await 保证本函数返回时首屏组件全部就绪
  await ensureContentComponents(document)
}

/* ── 顶栏导航分组下拉（oas-dropdown） ───────────────────────────
 *
 * 布局期用 items JSON 渲染分组菜单（子项 kind=action：站内项带 href 渲染为
 * role=menuitem 的 <a>，外链项不带 href）。菜单项选中经组件 oas-select
 * （composed）冒泡到 document，在此统一处理导航：
 * - 站内（/ 开头）→ navigateTo 走 SPA（鼠标点击时原生 <a> 的 click 已被路由
 *   捕获拦截为 SPA，两路汇合同一目标，竞态守卫保证只换一次内容）；
 * - 外链（http/https）→ window.open 新窗口（键盘 Enter 也能触发；外链项不带
 *   href 正是为了避免「锚点默认行为 + 此处再开一次」的双开标签）。
 * aria-current 同步：顶栏子节点被 SPA 换页整体替换后，重扫各分组的 items，
 * 当前页在组内则给触发器标注 aria-current="page"，并把面板内匹配路由的菜单
 * <a> 一并标注（面板在组件 shadow / portal 宿主 shadow 中，open shadow 可查）。
 */

/** 读取单个分组下拉的菜单项清单（items JSON）。 */
function navDropdownItems(dropdown: Element): Array<{ link: string; external: boolean }> {
  let parsed: unknown
  try {
    parsed = JSON.parse(dropdown.getAttribute('items') ?? '[]')
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  const out: Array<{ link: string; external: boolean }> = []
  for (const entry of parsed) {
    if (entry === null || typeof entry !== 'object') continue
    const record = entry as { value?: unknown }
    if (typeof record.value !== 'string' || record.value === '') continue
    out.push({ link: record.value, external: /^https?:/i.test(record.value) })
  }
  return out
}

/**
 * 收集下拉面板里的菜单链接锚点：菜单项 <a> 渲染在内层 oas-menu 的 shadow 里
 * （querySelectorAll 不跨 shadow 边界），需要逐层进入 oas-menu 的 shadowRoot。
 * root 可以是 oas-dropdown 的 shadow（未 portal）或 portal 宿主的 shadow（展开后
 * 整个面板迁移到 [data-oas-dropdown-portal] 宿主）。
 */
function menuAnchorsIn(root: ParentNode): HTMLAnchorElement[] {
  const out: HTMLAnchorElement[] = []
  for (const menu of root.querySelectorAll('oas-menu')) {
    if (menu.shadowRoot !== null) {
      out.push(...menu.shadowRoot.querySelectorAll<HTMLAnchorElement>('a.item[href]'))
    }
  }
  return out
}

/**
 * 键盘 / 程序化打开下拉时，焦点落在 oas-menu 的面板 ul（part=menu）上，UA 默认
 * outline 按 focus-visible 启发式画成直角黑框（rgb(16,16,16)），与圆角面板不协调。
 * 面板在 portal 宿主 shadow 内，外链样式够不着，这里内联接管焦点环：
 * focus/blur 时按 :focus-visible 启发式门控写主色圆角环（键盘开 → 有环；
 * 鼠标点开 → 面板虽被组件移入焦点但非 focus-visible → 无环，视觉保持原样）。
 * 颜色走主题 token，经 portal 宿主变量转发随明暗切换；只作用于导航分组下拉
 * 内的菜单，不碰搜索弹层与侧栏菜单。
 */
function armMenuFocusRing(root: ParentNode): void {
  for (const menu of root.querySelectorAll('oas-menu')) {
    const part = menu.shadowRoot?.querySelector<HTMLElement>('[part="menu"]')
    if (!part || part.dataset.docsFocusRing === '1') continue
    part.dataset.docsFocusRing = '1'
    const syncRing = (): void => {
      // focus-visible 启发式在焦点落地时已按最近输入模态定好，事件内同步判定即可
      const visible = part.matches(':focus-visible')
      part.style.outline = visible ? '2px solid var(--oas-color-primary)' : ''
      part.style.outlineOffset = visible ? '2px' : ''
      part.style.borderRadius = visible ? 'var(--oas-radius-md, 8px)' : ''
    }
    part.addEventListener('focus', syncRing)
    part.addEventListener('blur', syncRing)
    syncRing()
  }
}

/** 把面板内与当前路由一致的菜单链接标注 aria-current="page"（展开后尽力同步）。 */
function syncDropdownPanelCurrent(dropdown: Element): void {
  const links = navDropdownItems(dropdown)
  const current = location.pathname + location.search
  const roots: Array<ParentNode> = []
  if (dropdown.shadowRoot !== null) roots.push(dropdown.shadowRoot)
  // portal 宿主按 owner 归属匹配（多个下拉各有宿主，避免互相覆盖 aria-current）
  for (const host of document.querySelectorAll('[data-oas-dropdown-portal]')) {
    const owner = (host as unknown as { __overlayPortalOwner?: Element }).__overlayPortalOwner
    if (owner !== dropdown || host.shadowRoot === null) continue
    roots.push(host.shadowRoot)
  }
  for (const root of roots) {
    armMenuFocusRing(root)
    for (const anchor of menuAnchorsIn(root)) {
      const target = anchor.pathname + anchor.search
      const isExternal = /^https?:/i.test(anchor.getAttribute('href') ?? '')
      if (!isExternal && target === current) anchor.setAttribute('aria-current', 'page')
      else anchor.removeAttribute('aria-current')
    }
  }
  if (links.length === 0) return
}

/** 顶栏导航 aria-current 同步：触发器按组内是否含当前页标注，面板内链接尽力同步。 */
function syncNavCurrent(): void {
  const current = location.pathname + location.search
  for (const dropdown of document.querySelectorAll('oas-dropdown.docs-nav-dropdown')) {
    const links = navDropdownItems(dropdown)
    const trigger = dropdown.querySelector('button')
    if (trigger !== null) {
      if (links.some((item) => item.link === current)) trigger.setAttribute('aria-current', 'page')
      else trigger.removeAttribute('aria-current')
    }
    syncDropdownPanelCurrent(dropdown)
  }
}

/** 启动导航分组交互（幂等，document 级事件委托——SPA 换页替换宿主元素后依旧生效）。 */
function bootNavDropdowns(): void {
  document.addEventListener('oas-select', (event) => {
    const target = event.target
    if (!(target instanceof Element) || !target.matches('oas-dropdown.docs-nav-dropdown')) return
    const detail = (event as CustomEvent<{ value?: unknown }>).detail
    const link = typeof detail?.value === 'string' ? detail.value : ''
    if (link === '') return
    if (link.startsWith('/')) {
      navigateTo(link)
    } else if (/^https?:/i.test(link)) {
      window.open(link, '_blank', 'noopener,noreferrer')
    }
  })
  // 面板展开后（菜单迁移到 portal 宿主）重放 aria-current；触发器状态随换页同步
  document.addEventListener('oas-open-change', (event) => {
    const target = event.target
    if (!(target instanceof Element) || !target.matches('oas-dropdown.docs-nav-dropdown')) return
    const detail = (event as CustomEvent<{ open?: boolean }>).detail
    if (detail?.open) window.setTimeout(() => syncDropdownPanelCurrent(target), 50)
  })
  // SPA 换页（含语言切换）整体替换顶栏子节点 → 重扫触发器与面板
  const topbar = document.querySelector('.docs-topbar')
  if (topbar !== null) {
    new MutationObserver(() => syncNavCurrent()).observe(topbar, { childList: true })
  }
  syncNavCurrent()
}

/* ── dev 内容热更新（仅 dev 生效；构建产物中 import.meta.hot 被 Vite 静态
 *    替换为 undefined，整块代码消除，无产物副作用） ────────────────── */
function bootDevContentHotReload(): void {
  if (import.meta.hot === undefined) return
  import.meta.hot.on('oaspress:content-changed', () => {
    // 任何页面内容变更都可能使预取缓存里的其它页过期：先整表失效再原地刷新当前页
    invalidatePageCache()
    refreshCurrentPageAsync()
    // 索引随内容变更在 dev 侧重建：丢弃当前实例，下次检索拉新索引
    resetSearchIndex()
  })
}

/* 启动时机由调用方决定：框架默认入口（虚拟模块）与自定义 `assets/client.ts`
 * 都显式调用本函数；模块被多次加载 / 多次调用时由 booted 标记保证幂等。 */
