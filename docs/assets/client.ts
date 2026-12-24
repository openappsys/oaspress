/**
 * 站点客户端入口：注册 oas-ui 组件、载入主题 token 与站点样式，
 * 接上壳层交互（主题切换、语言切换、侧栏导航）与客户端路由（SPA 式换页）。
 * 零框架，仅原生自定义元素。
 */

// 按需子路径引入：只注册本站点用到的组件，避免全量入口打进整包
import '@oas-ui/ui/basic/button'
import '@oas-ui/ui/feedback/alert'
import '@oas-ui/ui/navigation/tabs'
import '@oas-ui/ui/navigation/app-bar'
import '@oas-ui/ui/navigation/anchor'
import '@oas-ui/ui/navigation/breadcrumb'
import '@oas-ui/ui/navigation/back-top'
import '@oas-ui/ui/navigation/command'
import '@oas-ui/ui/layout/sidebar'
import '@oas-ui/ui/form/select'
import '@oas-ui/ui/data/code'
import '@oas-ui/ui/data/collapsible'
import '@oas-ui/theme'
import './site.css'
import { defineDocsDemoElement } from './demo-element.js'
import { bootRouter, localeKeyFromPathname, navigateTo } from './router.js'
import { bootSearch } from './search.js'

defineDocsDemoElement()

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
}

/** 顶栏主题控件回填当前模式（客户端启动与 SPA 换页后调用；构建期 HTML 只给缺省值）。 */
function syncThemeControl(): void {
  document.getElementById('docs-theme-select')?.setAttribute('value', themeMode())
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
  const select = document.getElementById('docs-lang-switch')
  let routes: Record<string, string[]> = {}
  try {
    routes = JSON.parse(select?.getAttribute('data-routes') ?? '{}') as Record<string, string[]>
  } catch {
    routes = {}
  }
  const keys = Object.keys(routes)
  const currentKey = localeKeyFromPathname(location.pathname, keys)
  if (targetKey === currentKey) return

  // 去掉当前语言前缀得到语言内路由（root 无前缀；/en → /）
  const prefix = currentKey === 'root' ? '' : `/${currentKey}`
  const inner =
    location.pathname === prefix
      ? '/'
      : location.pathname.startsWith(prefix + '/')
        ? location.pathname.slice(prefix.length)
        : location.pathname

  const list = routes[targetKey] ?? []
  let target = targetKey === 'root' ? inner : `/${targetKey}${inner === '/' ? '' : inner}`
  if (!list.includes(target)) {
    // 目标语言没有该页的翻译 → 跳目标语言首页
    target = targetKey === 'root' ? '/' : `/${targetKey}`
  }
  navigateTo(target)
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
  // 初始主题模式回填（静态 HTML 不预知客户端主题偏好）
  syncThemeControl()
  // auto 态跟随系统偏好变化（dark / light 固定态不响应）；监听常驻，回调按当前存储值判定
  darkQuery.addEventListener('change', () => {
    if (themeMode() === 'auto') applyDarkClass('auto')
  })
}

function bootSidebarNav(): void {
  for (const sidebar of document.querySelectorAll('oas-sidebar')) {
    sidebar.addEventListener('oas-select', (event) => {
      const detail = (event as CustomEvent<{ value?: unknown }>).detail
      const target = typeof detail?.value === 'string' ? detail.value : ''
      // 分组父项的 value 以 __group_ 开头，仅路由值（以 / 开头）参与导航
      if (!target.startsWith('/') || target === location.pathname) return
      // SPA 换页：只替换内容区；路由不可用时由 navigateTo 回退整页跳转
      navigateTo(target)
    })
  }
}

/**
 * 移动端抽屉（≤768px）：顶栏汉堡钮（oas-menu-toggle）切换 oas-sidebar 的
 * `drawer-open` 属性（组件 ≤768px 自动转 fixed 抽屉 + 遮罩，Esc / 遮罩点击由
 * 组件自行移除该属性）。宿主职责：
 * - 汉堡钮点击 → toggleAttribute('drawer-open')
 * - `menu-open` 回写同步汉堡钮 aria-expanded：抽屉打开与组件自动关闭都经
 *   MutationObserver 观察同一属性，单一数据源不双写
 * - 侧栏选中导航 / SPA 换页前主动收起抽屉（换页后新内容不该被浮层盖住）
 * 侧栏宿主元素跨 SPA 换页常驻（路由只改 items / active 属性），观察一次即可。
 */
function bootMobileDrawer(): void {
  const sidebar = () => document.getElementById('docs-sidebar')
  const appbar = () => document.querySelector('.docs-topbar')

  const syncMenuOpen = (): void => {
    appbar()?.toggleAttribute('menu-open', sidebar()?.hasAttribute('drawer-open') ?? false)
  }
  const closeDrawer = (): void => {
    sidebar()?.removeAttribute('drawer-open')
    syncMenuOpen()
  }

  document.addEventListener('oas-menu-toggle', () => {
    const sb = sidebar()
    if (!sb) return
    sb.toggleAttribute('drawer-open')
    syncMenuOpen()
  })
  // 组件在 Esc / 遮罩点击 / 断点回桌面时自移除 drawer-open → 回写 menu-open
  const mo = new MutationObserver(syncMenuOpen)
  const sb = sidebar()
  if (sb) mo.observe(sb, { attributes: true, attributeFilter: ['drawer-open'] })
  // 侧栏条目点选导航后收起抽屉（选中值即当前路由的分支不动抽屉，仅导航分支收起）
  sidebar()?.addEventListener('oas-select', () => {
    if (sidebar()?.hasAttribute('drawer-open')) closeDrawer()
  })
  // SPA 换页（含程序化导航兜底）前收起抽屉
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

function boot(): void {
  bootRouter()
  bootShellControls()
  bootSidebarNav()
  bootMobileDrawer()
  bootCodeCopy()
  bootSearch()
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot)
} else {
  boot()
}
