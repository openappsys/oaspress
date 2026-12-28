/**
 * 站内搜索（Pagefind 静态索引 + oas-command 搜索弹层，客户端零框架）。
 *
 * - 弹层为 oas-command 单例（构建期写进静态 HTML，SPA 换页不替换）：
 *   键盘 ↑/↓/Enter/Esc、焦点陷阱与 Ctrl/Cmd+K 唤起由组件内置；
 *   should-filter="false" → 本地过滤关闭，结果完全来自 Pagefind。
 * - Pagefind 索引 build 随产物（dist/pagefind/）产出，dev 由 dev 中间件服务
   （后台轻量索引）；运行时按 data-search-src 动态 import（@vite-ignore，不进
 *   客户端包）；索引缺失 / 加载失败在弹层内给可读空态文案，不抛 console error。
 * - 输入防抖 ~150ms；空查询显示提示；最多取 8 条（标题 + 摘要），点击结果
 *   走现有 SPA 路由（navigateTo），组件选中后自行关闭并归还焦点。
 * - 摘要关键词高亮：优先用 Pagefind 的 excerpt（含 <mark> 标记），白名单净化
 *   （全部 HTML 转义后仅还原成对 <mark>）后以 DOM 方式写入结果描述——组件的
 *   description 只按纯文本渲染（oas-command 内部 textContent），高亮在站点侧
 *   对已渲染描述节点做增强（不改组件源码、不引入任何 HTML 注入面）。
 * - 多语言：索引按每页 <html lang> 分语言，检索语言跟随当前页 lang；
 *   SPA 切换语言后监听 html lang 变化销毁重建 Pagefind；oas-ui 组件内置
 *   文案（占位符 / 底部提示等）经 @oas-ui/i18n 与页面语言同步。
 */

import { loadLocale, setLocale } from '@oas-ui/i18n/registry'
import { navigateTo } from './router.js'
import { ensureCommand } from './lazy-components.js'

/** 弹层空态文案词表（layout 渲染在 data-search-strings 里，随 SPA 换页同步）。 */
interface SearchStrings {
  prompt: string
  noResults: string
  preparing: string
  unavailable: string
  loadFailed: string
}

/** Pagefind 结果数据（标题 / 摘要 / 路由；excerpt 含 <mark> 高亮标记）。 */
interface PagefindPageData {
  url?: string
  meta?: { title?: string }
  excerpt?: string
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
    preparing: parsed.preparing ?? 'Preparing the search index, please try again…',
    unavailable: parsed.unavailable ?? 'Search is unavailable',
    loadFailed: parsed.loadFailed ?? 'Failed to load search',
  }
}

/* ── 空态文案（slot 内容，按状态 + 当前语言渲染） ─────────── */

type EmptyState = 'prompt' | 'noResults' | 'preparing' | 'unavailable' | 'loadFailed'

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
    case 'preparing':
      el.textContent = strings.preparing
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
/** 永久失败（build 产物索引确实缺失 / 加载持续失败）：不再重试，空态给「加载失败」。 */
let pagefindFailed = false
/**
 * Pagefind 生命周期串行队列（FIFO）：import / options / init 与 destroy 全部在此队列中
 * 严格一个接一个执行。同一 ESM 模块单例绝不会并发 init，也不会在 init 途中被另一任务
 * destroy；并发 ensure 任务在队列中轮到执行时先查 pagefindReady 自动合并结果。
 */
let pagefindLifecycleQueue: Promise<unknown> = Promise.resolve()
let pagefindBaseUrl = '/'

/** dev 模式标记（layout 在 dev 给搜索命令写 data-search-dev）：失败可重试。 */
function isDevSearch(): boolean {
  return commandEl()?.hasAttribute('data-search-dev') ?? false
}

/** 从 pagefind.js 加载路径推导结果链接 baseUrl（根路径站点 → '/'，子路径部署 → 前缀）。 */
function baseUrlFromSrc(src: string): string {
  const stripped = src.replace(/pagefind\/pagefind\.js(\?.*)?$/, '')
  return stripped === '' ? '/' : stripped
}

/** 标记失败：仅非 dev 场景置永久失败；dev 存在索引后台建索引的窗口期，允许下次重试。 */
function markLoadFailure(): void {
  if (!isDevSearch()) pagefindFailed = true
}

function enqueuePagefindLifecycle<T>(job: () => Promise<T>): Promise<T> {
  const run = pagefindLifecycleQueue.then(job, job)
  pagefindLifecycleQueue = run.then(
    () => undefined,
    () => undefined,
  )
  return run
}

/**
 * 经生命周期串行队列加载并完成 options + init：
 * - 轮到执行时若已就绪（前序并发任务已完成初始化）直接返回缓存实例，不重复 init；
 * - 失败（含 dev 索引未就绪窗口期）不污染缓存状态，下一任务自然重新加载/重试；
 * - 仅非 dev 持续失败置 pagefindFailed（由 markLoadFailure 处理）。
 */
function ensurePagefind(): Promise<PagefindApi | null> {
  if (pagefindFailed) return Promise.resolve(null)
  if (pagefindModule !== null && pagefindReady) return Promise.resolve(pagefindModule)
  return enqueuePagefindLifecycle(async (): Promise<PagefindApi | null> => {
    try {
      if (pagefindFailed) return null
      if (pagefindModule !== null && pagefindReady) return pagefindModule

      let mod = pagefindModule
      if (mod === null) {
        const raw = commandEl()?.getAttribute('data-search-src') ?? ''
        if (raw === '') {
          markLoadFailure()
          return null
        }
        // data-search-src 是页面相对路径（布局按页面深度写 rel 前缀）：原生 import()
        // 以模块自身 URL 为基准解析相对路径，须先按页面 URL 解析成绝对地址
        let src: string
        try {
          src = new URL(raw, location.href).href
        } catch {
          markLoadFailure()
          return null
        }
        pagefindBaseUrl = baseUrlFromSrc(src)
        // 运行时加载构建产物内的索引入口：不进客户端包（@vite-ignore 保持原样）
        mod = (await import(/* @vite-ignore */ src)) as PagefindApi
      }
      await mod.options({ baseUrl: pagefindBaseUrl })
      await mod.init()
      pagefindModule = mod
      pagefindReady = true
      return mod
    } catch {
      markLoadFailure()
      return null
    }
  })
}

/**
 * 销毁当前 Pagefind 实例（排到生命周期队列中、紧跟当前在途 init 之后执行，
 * 绝不与 init 并发操作同一模块单例）：下次检索按当前索引产物重建。
 */
function resetPagefindInstance(): void {
  void enqueuePagefindLifecycle(async (): Promise<void> => {
    pagefindReady = false
    const prev = pagefindModule
    pagefindModule = null
    if (prev !== null) {
      try {
        await prev.destroy()
      } catch {
        // 销毁异常忽略，继续下次重建
      }
    }
  }).catch(() => {})
}

/** dev 内容变更后调用（client.ts 的 HMR 事件）：丢弃实例 + 失败标记，允许重试。 */
export function resetSearchIndex(): void {
  resetPagefindInstance()
  pagefindFailed = false
}

/** 页面语言变化（SPA 切换语言）后销毁实例：下次检索按新语言重建（Pagefind 按 html lang 取索引）。 */
function resetPagefindForLang(): void {
  resetPagefindInstance()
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

/* ── 摘要关键词高亮（站点侧安全增强，不改 oas-ui 组件源码） ──────────
 *
 * Pagefind 的 excerpt 是含 <mark>…</mark> 的 HTML 片段；oas-command 组件的
 * description 只按纯文本渲染（内部 textContent）。做法：结果描述仍给纯文本
 * （plain_excerpt，组件照常渲染），渲染完成后在站点侧对描述节点做 DOM 增强
 * ——白名单净化（全部转义后仅还原成对的 <mark>/</mark>）后以 text node +
 * <mark> 元素写入，全程不经过 innerHTML，无任何 HTML 注入面。
 */

/** value（结果路由）→ 净化后的高亮摘要（仅含转义文本与成对 <mark> 标记）。 */
const excerptMap = new Map<string, string>()

/**
 * mark 高亮两种状态的颜色（面板在 portal 宿主 open shadow 里，外部选择器不可达，
 * 一律内联样式引用主题 token，明暗主题下自动重算）：
 * - 普通态：半透明主色胶囊 + 主色文字；
 * - 选中态：选中行底色是主色实底（--oas-color-primary），半透明胶囊叠上去会失去
 *   对比——改用不透明表面胶囊（--oas-color-bg）+ 正文文字色（--oas-color-text-primary），
 *   明暗主题都与实底行背景保持高对比。
 */
const NORMAL_MARK_BG = 'color-mix(in srgb, var(--oas-color-primary) 18%, transparent)'
const NORMAL_MARK_FG = 'var(--oas-color-primary-text)'
const SELECTED_MARK_BG = 'var(--oas-color-bg)'
const SELECTED_MARK_FG = 'var(--oas-color-text-primary)'

/** 解码 HTML 实体（&quot; / &amp; / &lt; …）为真实字符：textarea 是 RCDATA 上下文，
 *  innerHTML 赋值只做实体解码、不创建任何元素，安全无脚本执行面。 */
function decodeHtmlEntities(input: string): string {
  const textarea = document.createElement('textarea')
  textarea.innerHTML = input
  return textarea.value
}

/**
 * 预处理 Pagefind 摘要（含 <mark> 标记与实体）：解码实体后返回。
 * 真正的「白名单」在 fillExcerpt——它按**精确匹配**的 <mark>/</mark> 标记切分，
 * 其余一切内容一律作为文本节点写入（text node 天然惰性，<img>/<script> 等
 * 任何标记都不会被解析），因此不存在 HTML 注入面。
 */
function sanitizeExcerpt(raw: string): string {
  if (raw === '') return ''
  return decodeHtmlEntities(raw)
}

/** 把预处理后的摘要写入节点：精确匹配的 <mark> 切分 → mark 元素；其余 → 文本节点（无 HTML 解析）。 */
function fillExcerpt(node: HTMLElement, html: string): void {
  node.replaceChildren()
  let mark: HTMLElement | null = null
  let text = ''
  const flushText = (): void => {
    if (text !== '') {
      ;(mark ?? node).append(text)
      text = ''
    }
  }
  // 只认精确的 <mark> / </mark> 标记；开标记未闭合时保持到节点末尾（限定在描述节点内，
  // 安全）；未配对的闭标记丢弃；其他一切字符序列都是惰性文本
  for (const token of html.split(/(<mark>|<\/mark>)/)) {
    if (token === '<mark>') {
      flushText()
      mark = document.createElement('mark')
      // 高亮样式以内联样式写入（面板在 portal 宿主 open shadow 里，外部选择器
      // 不可达）：值全部引用主题 token，:root 定义的变量自然继承进 shadow，明暗
      // 自适应。这里先写普通态；选中行由 syncMarkColors 按行选中态统一刷色
      mark.style.background = NORMAL_MARK_BG
      mark.style.color = NORMAL_MARK_FG
      mark.style.borderRadius = '3px'
      mark.style.padding = '0 1px'
      node.append(mark)
    } else if (token === '</mark>') {
      flushText()
      mark = null
    } else {
      text += token
    }
  }
  flushText()
  // 纯空白 / 空的高亮标记不保留胶囊壳：实底背景下空白 mark 会渲染成无字小色块，解包回普通文本节点
  for (const m of Array.from(node.querySelectorAll('mark'))) {
    if ((m.textContent ?? '').trim() === '') m.replaceWith(document.createTextNode(m.textContent ?? ''))
  }
  node.dataset.docsExcerptApplied = '1'
}

/**
 * 对已渲染的结果行应用摘要高亮：行节点带 data-value（结果路由），描述节点为
 * shadow 内 [part="option-desc"]。面板可能被 oas-command portal 迁到宿主
 * （[data-oas-command-portal]）的 open shadow 里——两处都查。已应用过的节点
 * 跳过（防 MutationObserver 回路）。填充完成后按当前选中行同步一次 mark
 * 选中态颜色（首帧默认选中行立即带选中态高亮）。
 */
function applyExcerpts(): void {
  const command = commandEl()
  if (command === null || excerptMap.size === 0) return
  const roots: Array<ParentNode> = []
  if (command.shadowRoot !== null) roots.push(command.shadowRoot)
  for (const host of document.querySelectorAll('[data-oas-command-portal]')) {
    if (host.shadowRoot !== null) roots.push(host.shadowRoot)
  }
  for (const root of roots) {
    for (const row of root.querySelectorAll('[data-value]')) {
      const desc = row.querySelector<HTMLElement>('[part="option-desc"]')
      if (desc === null || desc.dataset.docsExcerptApplied === '1') continue
      const html = excerptMap.get(row.getAttribute('data-value') ?? '')
      if (html === undefined) continue
      fillExcerpt(desc, html)
    }
  }
  syncMarkColors()
}

/**
 * 按行选中态同步 mark 颜色：选中行（aria-selected=true 或 .active）的 mark 刷成
 * 选中态（不透明表面胶囊 + 正文文字色），其余行恢复普通态。直接写 mark.style——
 * 观察器 attributeFilter 只含 aria-selected / class，不监听 style，因此不会触发
 * 观察器回路。oas-command 切换选中项走 syncActive 只改 class / aria-selected
 * （不重建 DOM），本函数负责让 mark 颜色跟上选中变化。
 */
function syncMarkColors(): void {
  const command = commandEl()
  const roots: Array<ParentNode> = []
  if (command !== null && command.shadowRoot !== null) roots.push(command.shadowRoot)
  for (const host of document.querySelectorAll('[data-oas-command-portal]')) {
    if (host.shadowRoot !== null) roots.push(host.shadowRoot)
  }
  for (const root of roots) {
    for (const row of root.querySelectorAll<HTMLElement>('[data-value]')) {
      const selected = row.getAttribute('aria-selected') === 'true' || row.classList.contains('active')
      const bg = selected ? SELECTED_MARK_BG : NORMAL_MARK_BG
      const fg = selected ? SELECTED_MARK_FG : NORMAL_MARK_FG
      for (const mark of row.querySelectorAll<HTMLElement>('[part="option-desc"] mark')) {
        mark.style.background = bg
        mark.style.color = fg
      }
    }
  }
}

/** 摘要高亮兜底重应用（rAF 一帧后）：覆盖 portal 迁移 / 组件异步重渲染的路径。 */
let excerptRaf = 0
function scheduleExcerptApply(): void {
  if (excerptRaf !== 0) return
  excerptRaf = requestAnimationFrame(() => {
    excerptRaf = 0
    applyExcerpts()
  })
}

function resultToItem(page: PagefindPageData): { label: string; value: string; description: string } {
  const url = normalizeUrl(page.url ?? '')
  const description = (page.plain_excerpt ?? '').replace(/\s+/g, ' ').trim()
  // 富文本高亮摘要（含 <mark>）：净化后存表，行渲染完成后由 applyExcerpts 写入；
  // 无 excerpt 回退纯文本描述（不高亮）
  const rawExcerpt = (page.excerpt ?? '').replace(/\s+/g, ' ').trim()
  if (rawExcerpt !== '') excerptMap.set(url, sanitizeExcerpt(rawExcerpt))
  return {
    label: page.meta?.title?.trim() || url || '…',
    value: url,
    description,
  }
}

async function runSearch(rawTerm: string): Promise<void> {
  const el = commandEl()
  if (el === null) return
  const term = rawTerm.trim()
  const seq = ++searchSeq

  if (term === '') {
    el.removeAttribute('loading')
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
    // dev 索引后台重建的窗口期给「准备中」（可重试）；build 产物缺失给「加载失败」
    setEmpty(el.hasAttribute('data-search-src') ? (isDevSearch() ? 'preparing' : 'loadFailed') : 'unavailable')
    return
  }
  try {
    const response = await ready.search(term)
    if (seq !== searchSeq) return
    const top = response.results.slice(0, SEARCH_RESULTS_LIMIT)
    const pages = await Promise.all(top.map((result) => result.data()))
    if (seq !== searchSeq) return
    excerptMap.clear()
    el.removeAttribute('loading') // 先落 loading（触发一次重渲染），再写新结果
    el.setAttribute('items', JSON.stringify(pages.map(resultToItem)))
    setEmpty(pages.length === 0 ? 'noResults' : 'prompt', term)
    // 行渲染是同步的，但面板可能在 portal 宿主 shadow：直接应用 + rAF 兜底
    applyExcerpts()
    scheduleExcerptApply()
  } catch {
    if (seq !== searchSeq) return
    el.removeAttribute('loading')
    el.setAttribute('items', '[]')
    setEmpty('loadFailed')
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
  // 弹层已打开（组件已升级）：补挂摘要观察器并兜底重放高亮（覆盖懒加载后首次打开）
  attachExcerptObserver()
  scheduleAttachExcerptObserver()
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
  void openSearchOverlay()
}

/**
 * 打开搜索弹层：弹层组件按需加载（首屏静态依赖不含 oas-command），升级完成
 * 后再写 open 属性（组件接管后自动聚焦输入框）。重复调用共享同一加载 Promise。
 */
async function openSearchOverlay(): Promise<void> {
  await ensureCommand()
  commandEl()?.setAttribute('open', '')
  // 懒加载后 shadowRoot 已就绪：立即挂一次并在下一帧补挂（覆盖组件首帧渲染 portal 的场景）
  attachExcerptObserver()
  scheduleAttachExcerptObserver()
}

/**
 * Ctrl/Cmd+K 兜底：弹层组件升级前（chunk 尚在加载 / 尚未空闲预取完成）内置
 * hotkey 未生效，在此拦截并走按需加载后打开；组件升级后不再拦截，交给组件
 * 内置 hotkey（toggle 语义 + preventDefault）处理，避免双触发。
 */
function onDocumentKeydown(event: KeyboardEvent): void {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return
  if (event.key.toLowerCase() !== 'k') return
  if (customElements.get('oas-command') !== undefined) return
  event.preventDefault()
  void openSearchOverlay()
}

/** 摘要高亮重应用兜底：组件 shadow 与 portal 宿主 shadow 内重渲染后重放（fillExcerpt 自带已应用标记防回路）。 */
let excerptObserver: MutationObserver | null = null
const observedExcerptRoots = new WeakSet<ShadowRoot>()

function attachExcerptObserver(): void {
  const roots: Array<ShadowRoot | null> = [commandEl()?.shadowRoot ?? null]
  for (const host of document.querySelectorAll('[data-oas-command-portal]')) {
    roots.push(host.shadowRoot)
  }
  const validRoots = roots.filter((r): r is ShadowRoot => r !== null)
  if (validRoots.length === 0) return
  // applyExcerpts 内部已调用 syncMarkColors（且有已应用标记守卫防回路），回调只调一次
  excerptObserver ??= new MutationObserver(() => {
    applyExcerpts()
  })
  for (const root of validRoots) {
    if (!observedExcerptRoots.has(root)) {
      // attributes 只订阅 aria-selected / class（oas-command 切换选中项的
      // syncActive 只改这两者）：fillExcerpt 写 data-* 已应用标记、
      // syncMarkColors 写 mark.style 都不在过滤范围，不会触发观察器回路
      excerptObserver.observe(root, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-selected', 'class'],
      })
      observedExcerptRoots.add(root)
    }
  }
  applyExcerpts()
  syncMarkColors()
}

function scheduleAttachExcerptObserver(): void {
  window.requestAnimationFrame(() => attachExcerptObserver())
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

/** 启动搜索（幂等）：事件委托 + 语言同步 + 平台标注 + 高亮观察器。 */
export function bootSearch(): void {
  if (document.documentElement.dataset.docsSearchBooted === '1') return
  document.documentElement.dataset.docsSearchBooted = '1'
  markPlatform()
  syncI18nLocale()
  attachExcerptObserver()
  // 空态插槽补 live 语义：无结果 / 准备中 / 加载失败等文案变化对读屏播报
  // （aria-live=polite：不打断当前朗读，闲时播报）。弹层为单例且 SPA 换页不替换，
  // 启动时补挂一次即可；首次赋值不触发播报，此后 renderEmpty 的每次文案变化都会播报。
  document.querySelector('.docs-search-empty')?.setAttribute('aria-live', 'polite')
  document.documentElement.addEventListener('oas-open-change', onOpenChange)
  document.documentElement.addEventListener('oas-input', onSearchInput)
  document.documentElement.addEventListener('oas-select', onResultSelect)
  document.addEventListener('click', onDocumentClick)
  document.addEventListener('keydown', onDocumentKeydown, true)
  // html lang 是 SPA 换语言的权威信号（客户端路由换页时同步），属性变化即按新语言重建
  new MutationObserver(onLangChange).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['lang'],
  })
  renderEmpty()
}
