/**
 * 站内搜索（Pagefind 静态索引 + oas-command 搜索弹层，客户端零框架）。
 *
 * - 弹层为 oas-command 单例（构建期写进静态 HTML，SPA 换页不替换）：
 *   键盘 ↑/↓/Enter/Esc、焦点陷阱与 Ctrl/Cmd+K 唤起由组件内置；
 *   should-filter="false" → 本地过滤关闭，结果完全来自 Pagefind。
 * - Pagefind 索引在构建产物里（dist/pagefind/），运行时按 data-search-src
 *   动态 import（@vite-ignore，不进客户端包）；dev / 索引缺失 / 加载失败
 *   在弹层内给可读空态文案，不抛 console error。
 * - 输入防抖 ~150ms；空查询显示提示；最多取 8 条（标题 + 摘要），点击结果
 *   走现有 SPA 路由（navigateTo），组件选中后自行关闭并归还焦点。
 * - 多语言：索引按每页 <html lang> 分语言，检索语言跟随当前页 lang；
 *   SPA 切换语言后监听 html lang 变化销毁重建 Pagefind；oas-ui 组件内置
 *   文案（占位符 / 底部提示等）经 @oas-ui/i18n 与页面语言同步。
 */

import { loadLocale, setLocale } from '@oas-ui/i18n/registry'
import { navigateTo } from './router.js'

/** 弹层空态文案词表（layout 渲染在 data-search-strings 里，随 SPA 换页同步）。 */
interface SearchStrings {
  prompt: string
  noResults: string
  unavailable: string
  loadFailed: string
}

/** Pagefind 结果数据（只需要标题 / 摘要 / 路由）。 */
interface PagefindPageData {
  url?: string
  meta?: { title?: string }
  plain_excerpt?: string
}

interface PagefindResult {
  data(): Promise<PagefindPageData>
}

interface PagefindApi {
  options(options: { baseUrl?: string }): Promise<void> | void
  init(): Promise<void> | void
  destroy(): Promise<void> | void
  search(term: string): Promise<{ results: PagefindResult[] }>
}

/** 结果条数上限与输入防抖时长。 */
const SEARCH_RESULTS_LIMIT = 8
const SEARCH_DEBOUNCE_MS = 150

function commandEl(): HTMLElement | null {
  return document.getElementById('docs-search-command')
}

function searchStrings(): SearchStrings {
  let parsed: Partial<SearchStrings> = {}
  try {
    parsed = JSON.parse(commandEl()?.getAttribute('data-search-strings') ?? '{}') as Partial<SearchStrings>
  } catch {
    parsed = {}
  }
  return {
    prompt: parsed.prompt ?? 'Type keywords to search',
    noResults: parsed.noResults ?? 'No results for "{query}"',
    unavailable: parsed.unavailable ?? 'Search is unavailable',
    loadFailed: parsed.loadFailed ?? 'Failed to load search',
  }
}

/* ── 空态文案（slot 内容，按状态 + 当前语言渲染） ─────────── */

type EmptyState = 'prompt' | 'noResults' | 'unavailable' | 'loadFailed'

let emptyState: EmptyState = 'prompt'
let emptyQuery = ''

function renderEmpty(): void {
  const el = document.querySelector('.docs-search-empty')
  if (!el) return
  const strings = searchStrings()
  switch (emptyState) {
    case 'prompt':
      el.textContent = strings.prompt
      break
    case 'noResults':
      el.textContent = strings.noResults.replace('{query}', emptyQuery)
      break
    case 'unavailable':
      el.textContent = strings.unavailable
      break
    case 'loadFailed':
      el.textContent = strings.loadFailed
      break
  }
}

function setEmpty(state: EmptyState, query = ''): void {
  emptyState = state
  emptyQuery = query
  renderEmpty()
}

/* ── Pagefind 加载与检索（动态 import 构建产物里的 pagefind.js） ── */

let pagefindModule: PagefindApi | null = null
let pagefindReady = false
let pagefindFailed = false
let pagefindLoading: Promise<boolean> | null = null
let pagefindBaseUrl = '/'

/** 从 pagefind.js 加载路径推导结果链接 baseUrl（根路径站点 → '/'，子路径部署 → 前缀）。 */
function baseUrlFromSrc(src: string): string {
  const stripped = src.replace(/pagefind\/pagefind\.js(\?.*)?$/, '')
  return stripped === '' ? '/' : stripped
}

/** 动态加载索引入口并初始化（幂等）；失败标记 failed 并降级为空态提示，不抛错。 */
async function ensurePagefind(): Promise<PagefindApi | null> {
  if (pagefindFailed) return null
  if (pagefindModule !== null && pagefindReady) return pagefindModule
  if (pagefindModule === null) {
    if (pagefindLoading === null) {
      pagefindLoading = (async () => {
        const raw = commandEl()?.getAttribute('data-search-src') ?? ''
        if (raw === '') {
          pagefindFailed = true
          return false
        }
        // data-search-src 是页面相对路径（布局按页面深度写 rel 前缀）：原生 import()
        // 以模块自身 URL 为基准解析相对路径，须先按页面 URL 解析成绝对地址
        let src: string
        try {
          src = new URL(raw, location.href).href
        } catch {
          pagefindFailed = true
          return false
        }
        pagefindBaseUrl = baseUrlFromSrc(src)
        try {
          // 运行时加载构建产物内的索引入口：不进客户端包（@vite-ignore 保持原样）
          pagefindModule = (await import(/* @vite-ignore */ src)) as PagefindApi
          return true
        } catch {
          pagefindFailed = true
          return false
        }
      })()
    }
    if (!(await pagefindLoading)) return null
  }
  const mod = pagefindModule!
  try {
    await mod.options({ baseUrl: pagefindBaseUrl })
    await mod.init()
  } catch {
    pagefindFailed = true
    return null
  }
  pagefindReady = true
  return mod
}

/** 页面语言变化（SPA 切换语言）后销毁实例：下次检索按新语言重建（Pagefind 按 html lang 取索引）。 */
function resetPagefindForLang(): void {
  if (pagefindModule === null || !pagefindReady) return
  pagefindReady = false
  void Promise.resolve(pagefindModule.destroy()).catch(() => {})
}

/* ── oas-ui 内置文案语言同步（@oas-ui/i18n 跟随页面 html lang） ── */

let i18nLocaleLoaded = ''

function langBase(): string {
  return (document.documentElement.lang || '').trim().split('-')[0]?.toLowerCase() ?? ''
}

function syncI18nLocale(): void {
  const base = langBase()
  if (base === '' || base === i18nLocaleLoaded) return
  if (base === 'zh') {
    // zh-CN 为 oas-ui/i18n 默认 locale（组件入口已注册默认词表），直接切换
    i18nLocaleLoaded = 'zh'
    setLocale('zh-CN')
    return
  }
  void loadLocale(base)
    .then((locale) => {
      i18nLocaleLoaded = base
      setLocale(locale.name)
    })
    .catch(() => {
      // 词表缺失时保持当前 locale（组件侧英文兜底），静默即可
    })
}

/* ── 检索流程（防抖 + 竞态守卫 + 结果 → oas-command items） ── */

let searchSeq = 0
let debounceTimer: number | null = null

/**
 * 结果 URL 归一：Pagefind 返回的 page.url 可能是绝对地址或相对路径，
 * 统一解析成 pathname + search（丢弃 origin 与 hash，路由不依赖 hash），
 * 再去尾斜杠与路由对齐（根 '/' 保留）。
 */
function normalizeUrl(url: string): string {
  if (url === '') return url
  let path: string
  try {
    const parsed = new URL(url, location.origin)
    path = parsed.pathname + parsed.search
  } catch {
    // 无法解析：回退原逻辑（仅相对路径去尾斜杠）
    if (!url.startsWith('/')) return url
    path = url
  }
  const stripped = path.replace(/\/+$/, '')
  return stripped === '' ? '/' : stripped
}

function resultToItem(page: PagefindPageData): { label: string; value: string; description: string } {
  const url = normalizeUrl(page.url ?? '')
  return {
    label: page.meta?.title?.trim() || url || '…',
    value: url,
    description: (page.plain_excerpt ?? '').replace(/\s+/g, ' ').trim(),
  }
}

async function runSearch(rawTerm: string): Promise<void> {
  const el = commandEl()
  if (el === null) return
  const term = rawTerm.trim()
  const seq = ++searchSeq

  if (term === '') {
    el.setAttribute('items', '[]')
    setEmpty('prompt')
    return
  }

  el.setAttribute('loading', '')
  // dev（无 data-search-src）不发起任何索引请求，直接给不可用提示
  const ready = el.hasAttribute('data-search-src') ? await ensurePagefind() : null
  if (seq !== searchSeq) return // 期间有更新输入：本次结果作废
  if (ready === null) {
    el.removeAttribute('loading')
    el.setAttribute('items', '[]')
    setEmpty(el.hasAttribute('data-search-src') ? 'loadFailed' : 'unavailable')
    return
  }
  try {
    const response = await ready.search(term)
    if (seq !== searchSeq) return
    const top = response.results.slice(0, SEARCH_RESULTS_LIMIT)
    const pages = await Promise.all(top.map((result) => result.data()))
    if (seq !== searchSeq) return
    el.setAttribute('items', JSON.stringify(pages.map(resultToItem)))
    setEmpty(pages.length === 0 ? 'noResults' : 'prompt', term)
  } catch {
    if (seq !== searchSeq) return
    el.setAttribute('items', '[]')
    setEmpty('loadFailed')
  } finally {
    if (seq === searchSeq) el.removeAttribute('loading')
  }
}

function scheduleSearch(term: string): void {
  if (debounceTimer !== null) window.clearTimeout(debounceTimer)
  debounceTimer = window.setTimeout(() => {
    debounceTimer = null
    void runSearch(term)
  }, SEARCH_DEBOUNCE_MS)
}

/* ── 事件委托（SPA 换页安全：监听挂 document，按 target id 分发） ── */

function onOpenChange(event: Event): void {
  const el = event.target
  if (!(el instanceof Element) || el.id !== 'docs-search-command') return
  const detail = (event as CustomEvent<{ open?: boolean }>).detail
  if (!detail?.open) return
  const command = commandEl()
  if (command === null) return
  // 打开即给空态：索引缺失（dev）给不可用提示，否则给输入提示并后台预热索引
  if (!command.hasAttribute('data-search-src')) {
    command.setAttribute('items', '[]')
    setEmpty('unavailable')
    return
  }
  if (pagefindFailed) {
    command.setAttribute('items', '[]')
    setEmpty('loadFailed')
    return
  }
  command.setAttribute('items', '[]')
  setEmpty('prompt')
  void ensurePagefind().catch(() => {})
}

function onSearchInput(event: Event): void {
  const el = event.target
  if (!(el instanceof Element) || el.id !== 'docs-search-command') return
  const detail = (event as CustomEvent<{ value?: unknown }>).detail
  scheduleSearch(typeof detail?.value === 'string' ? detail.value : '')
}

function onResultSelect(event: Event): void {
  const el = event.target
  if (!(el instanceof Element) || el.id !== 'docs-search-command') return
  const detail = (event as CustomEvent<{ value?: unknown }>).detail
  const target = typeof detail?.value === 'string' ? detail.value : ''
  if (!target.startsWith('/')) return
  navigateTo(target) // 组件 close-on-select 默认开：选中后自行关闭并归还焦点
}

function onDocumentClick(event: MouseEvent): void {
  const target = event.target
  if (!(target instanceof Element)) return
  if (target.closest('#docs-search-trigger') === null) return
  commandEl()?.setAttribute('open', '')
}

/** 页面语言变化（SPA 切换语言 / 首次进入）：同步内置文案 locale、重置检索语言、刷新空态文案。 */
function onLangChange(): void {
  syncI18nLocale()
  resetPagefindForLang()
  renderEmpty()
}

/** macOS 检测 → 根元素 data-platform，快捷键标注（Ctrl K / ⌘K）由 CSS ::before 呈现。 */
function markPlatform(): void {
  const nav = navigator as { platform?: string; userAgent?: string }
  const hint = `${nav.platform ?? ''} ${nav.userAgent ?? ''}`
  if (/mac|iphone|ipad|ipod/i.test(hint)) {
    document.documentElement.setAttribute('data-platform', 'mac')
  }
}

/** 启动搜索（幂等）：事件委托 + 语言同步 + 平台标注。 */
export function bootSearch(): void {
  if (document.documentElement.dataset.docsSearchBooted === '1') return
  document.documentElement.dataset.docsSearchBooted = '1'
  markPlatform()
  syncI18nLocale()
  document.documentElement.addEventListener('oas-open-change', onOpenChange)
  document.documentElement.addEventListener('oas-input', onSearchInput)
  document.documentElement.addEventListener('oas-select', onResultSelect)
  document.addEventListener('click', onDocumentClick)
  // html lang 是 SPA 换语言的权威信号（客户端路由换页时同步），属性变化即按新语言重建
  new MutationObserver(onLangChange).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['lang'],
  })
  renderEmpty()
}
