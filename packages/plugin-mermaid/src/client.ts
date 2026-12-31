/**
 * Mermaid 按需渲染（oaspress-plugin-mermaid 客户端脚本）。
 * 经插件的 clientScripts 并入站点客户端 bundle（排在站点入口之前）；mermaid
 * ESM 经动态 import 拆为独立 chunk，首个占位出现时才请求。无 mermaid 的页面
 * 除一个 document 级事件监听外零副作用零请求。
 * 选项取参：工厂选项在构建期写进 SSR 占位 div 的 data 属性（框架 clientScripts
 * 契约是无参副作用 import，SSR HTML 即通道，见插件 README「选项」节）——
 * `data-mermaid-theme`（light 主题名，缺省 default）、`data-mermaid-auto-dark`
 * （'false' 时固定主题、不挂载暗色重渲染 Observer）。从首个占位读取（全页占位
 * 出自同一插件实例），无属性时回退缺省（兼容旧版占位 / 手写 div）。
 * 暗色主题：oaspress 主题态由 html.dark class 承载，MutationObserver 监听后重渲染。
 * SPA 换页：框架在内容替换完成后派发 `oaspress:navigate`（契约见
 * /guide/plugin-author；dev 内容热更新同样派发，SSR 首载不派发）——这里重扫
 * 新占位并渲染，已受理占位幂等跳过；SSR 首载与 SPA 重扫走同一条扫描路径。
 * 渲染串行排队：mermaid.render 并发调用不安全，首载、SPA 重扫、暗色重渲染的
 * 任务统一入队逐个执行；换页遗留的旧页节点按 isConnected 清出不再重画。
 * 失败模式（devWarn）：parse 校验失败 console.warn 并保留源码文本，不炸页。
 * 图表围栏的 SSR 占位由本包 markdownIt 覆写生成（含 alt="…" → data-alt）；
 * 接入教程见 /guide/diagrams-math。
 */

import type { MermaidConfig } from 'mermaid'

let mermaid: typeof import('mermaid')['default'] | null = null
let initialized = false

// 选项：SSR 占位 div 的 data 属性（见文件头），缺省回退与工厂缺省一致；
// 从首个占位读一次（工厂选项全站一致），无属性时回退缺省
let lightTheme = 'default'
let autoDark = true

const isDark = (): boolean => document.documentElement.classList.contains('dark')
const theme = (): MermaidConfig['theme'] => (autoDark && isDark() ? 'dark' : (lightTheme as MermaidConfig['theme']))

const ensureMermaid = async (): Promise<typeof import('mermaid')['default']> => {
  if (mermaid === null) mermaid = (await import('mermaid')).default
  if (!initialized) {
    initialized = true
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: theme() })
  }
  return mermaid
}

// 原始源码缓存：首渲染前缓存（渲染后占位 div 里已是 svg，textContent 读到的
// 会是 svg 内文本而非源码）；「已在表内」同时是受理标记——SPA 重扫据此幂等跳过
const sources = new Map<HTMLElement, string>()
const sourceOf = (node: HTMLElement): string => {
  let s = sources.get(node)
  if (s === undefined) {
    // SSR 占位里是 HTML 转义后的源码，浏览器解析后 textContent 即原文
    s = node.textContent ?? ''
    sources.set(node, s)
  }
  return s
}

let renderSeq = 0

const renderOne = async (node: HTMLElement): Promise<void> => {
  const source = sourceOf(node)
  try {
    const ok = await mermaid!.parse(source, { suppressErrors: true }).catch(() => false)
    if (ok === false) {
      console.warn(
        '[mermaid] 图表语法错误，已保留源码文本（页面其余内容不受影响）:',
        source.split('\n')[0]?.slice(0, 60) ?? '(空)',
      )
      return
    }
    const { svg } = await mermaid!.render(`oas-mermaid-${++renderSeq}`, source)
    node.innerHTML = svg
    // 无障碍可及名：mermaid 产物 svg 带 role="img" 但无替代文本（axe svg-img-alt），
    // 渲染后统一注入 <title>——优先取占位 div 的 data-alt（围栏行 alt="…" 声明，
    // 见 /guide/diagrams-math），缺省回退「图表 + 类型」。
    const svgEl = node.querySelector('svg')
    if (svgEl && svgEl.querySelector('title') === null) {
      const alt = node.dataset.alt?.trim()
      const kind = svgEl.getAttribute('aria-roledescription') ?? 'chart'
      const title = document.createElementNS('http://www.w3.org/2000/svg', 'title')
      title.textContent = alt && alt !== '' ? alt : `图表：${kind}`
      svgEl.insertBefore(title, svgEl.firstChild)
    }
    // 标记渲染完成 + 当时主题（dark/default），供主题切换后的重渲染同步与测试探针等待
    node.dataset.mermaidRendered = theme()
  } catch (err) {
    // 渲染期意外失败同样降级为源码文本，不炸页面
    console.warn('[mermaid] 渲染失败，已保留源码文本:', err)
  }
}

// 串行队列：mermaid.render 并发不安全——首载、SPA 换页重扫、暗色重渲染的
// 渲染任务统一入队逐个 await；renderOne 自带降级不抛，队列永不断链
let queue: Promise<void> = Promise.resolve()
const enqueue = (task: () => Promise<void>): void => {
  queue = queue.then(task).catch(() => {})
}

/** 重渲染全部「已渲染完成」的受理占位（暗色切换用）：换页遗留的旧页节点按
 * isConnected 清出不再重画（显式 false 才算脱离——最小 DOM 桩无该属性，不得误判）；
 * 渲染中 / 排队中的占位交给各自任务，不重复渲染。 */
const rerenderAll = async (): Promise<void> => {
  for (const node of Array.from(sources.keys())) {
    if (node.isConnected === false) {
      sources.delete(node)
      continue
    }
    if (node.dataset.mermaidRendered === undefined) continue
    await renderOne(node)
  }
}

// 暗色跟随（autoDark !== false，懒挂载）：html.dark 切换 → 主题变化 → 串行清空
// 重渲染（mermaid 不支持运行时换 theme 重入，直接重画）。只重画「已渲染完成」
// 的节点（渲染中 / 排队中的交给各自任务）；SPA 换页后遗留在表里的旧页节点
//（已随内容替换脱离文档）按 isConnected 清出，不再重画。
let darkObserved = false
const ensureDarkFollow = (): void => {
  if (darkObserved || !autoDark) return
  darkObserved = true
  let lastDark = isDark()
  new MutationObserver(() => {
    const dark = isDark()
    if (dark === lastDark) return
    lastDark = dark
    if (mermaid === null) {
      // 引擎未就绪（首载 chunk 在途）：同步重初始化无从谈起，整任务入队兜底——
      // 队列前序的首载任务会按当前 theme() 初始化并渲染，本任务随后幂等重画
      enqueue(async () => {
        await ensureMermaid()
        await rerenderAll()
      })
      return
    }
    // 引擎已就绪：主题重入同步执行（新主题先于任何在途 / 后续渲染任务被感知）；
    // 重渲染入串行队列（mermaid.render 并发调用不安全，逐张 await）
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: theme() })
    enqueue(() => rerenderAll())
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
}

/**
 * 扫描占位并渲染：SSR 首载与 `oaspress:navigate`（SPA 换页 / dev 热更新后框架
 * 派发，见文件头）共用本路径；重复调用幂等（源码已缓存的受理占位跳过）。
 * 渲染任务入串行队列逐张 await（mermaid.render 并发不安全）。
 */
const scan = (): void => {
  let optionsNode: HTMLElement | null = null
  const fresh: HTMLElement[] = []
  for (const node of document.querySelectorAll<HTMLElement>('div.mermaid')) {
    if (sources.has(node)) continue // 已受理（首载 / 上次换页扫过）：幂等跳过
    sourceOf(node) // 首渲染前缓存源码（受理标记同时落位）
    if (optionsNode === null) optionsNode = node
    fresh.push(node)
  }
  if (fresh.length === 0) return
  // 选项从首个占位读一次（工厂选项全站一致；无属性回退缺省）
  if (optionsNode !== null) {
    lightTheme = (optionsNode.dataset.mermaidTheme ?? '').trim() || 'default'
    autoDark = optionsNode.dataset.mermaidAutoDark !== 'false'
  }
  ensureDarkFollow()
  const batch = fresh
  enqueue(async () => {
    await ensureMermaid()
    for (const node of batch) await renderOne(node)
  })
}

// 首载扫一次（SSR 占位渲染），并等首批渲染完成——保持「模块求值完成即首屏
// mermaid 已就绪」的既有契约（单测 / 验证探针 import 完即可断言）；此后 SPA 换页
// / dev 内容热更新由框架的 oaspress:navigate 事件驱动重扫。
// addEventListener 防御式注册：最小 DOM 环境（单测桩）可能不提供该 API——监听
// 是 SPA 场景增强，缺 API 不得阻断首载启动。
scan()
document.addEventListener?.('oaspress:navigate', scan)
await queue

// 空导出：把本文件标成 ES 模块——顶层 await 需要（tsc）；对 Vite 打包无影响
export {}
