/**
 * Mermaid 按需渲染（oaspress-plugin-mermaid 客户端脚本）。
 * 经插件的 clientScripts 并入站点客户端 bundle（排在站点入口之前）；mermaid
 * ESM 经动态 import 拆为独立 chunk，首次执行到 import() 时才请求。无 mermaid 的
 * 页面零请求（脚本启动时探测占位 div，无命中不产生任何副作用）。
 * 选项取参：工厂选项在构建期写进 SSR 占位 div 的 data 属性（框架 clientScripts
 * 契约是无参副作用 import，SSR HTML 即通道，见插件 README「选项」节）——
 * `data-mermaid-theme`（light 主题名，缺省 default）、`data-mermaid-auto-dark`
 * （'false' 时固定主题、不挂载暗色重渲染 Observer）。从首个占位读取（全页占位
 * 出自同一插件实例），无属性时回退缺省（兼容旧版占位 / 手写 div）。
 * 暗色主题：oaspress 主题态由 html.dark class 承载，MutationObserver 监听后重渲染。
 * 失败模式（devWarn）：parse 校验失败 console.warn 并保留源码文本，不炸页。
 * 图表围栏的 SSR 占位由本包 markdownIt 覆写生成（含 alt="…" → data-alt）；
 * 接入教程见 /guide/diagrams-math。
 */

import type { MermaidConfig } from 'mermaid'

const nodes = Array.from(document.querySelectorAll<HTMLElement>('div.mermaid'))
if (nodes.length > 0) {
  const { default: mermaid } = await import('mermaid')

  // 选项：SSR 占位 div 的 data 属性（见文件头），缺省回退与工厂缺省一致
  const first = nodes[0]!
  const lightTheme = (first.dataset.mermaidTheme ?? '').trim() || 'default'
  const autoDark = first.dataset.mermaidAutoDark !== 'false'

  const isDark = (): boolean => document.documentElement.classList.contains('dark')
  const theme = (): MermaidConfig['theme'] => (autoDark && isDark() ? 'dark' : (lightTheme as MermaidConfig['theme']))

  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: theme() })

  let renderSeq = 0

  // 原始源码缓存：首次渲染后占位 div 里已是 svg，重渲染（主题切换）时
  // textContent 读到的会是 svg 内文本而非源码——首渲染前缓存一份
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

  const renderOne = async (node: HTMLElement): Promise<void> => {
    const source = sourceOf(node)
    try {
      const ok = await mermaid.parse(source, { suppressErrors: true }).catch(() => false)
      if (ok === false) {
        console.warn(
          '[mermaid] 图表语法错误，已保留源码文本（页面其余内容不受影响）:',
          source.split('\n')[0]?.slice(0, 60) ?? '(空)',
        )
        return
      }
      const { svg } = await mermaid.render(`oas-mermaid-${++renderSeq}`, source)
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

  const renderAll = async (): Promise<void> => {
    for (const node of nodes) await renderOne(node)
  }

  await renderAll()

  // 暗色跟随（autoDark !== false）：html.dark 切换 → 主题变化 → 串行清空重渲染
  // （mermaid 不支持运行时换 theme 重入，直接重画；mermaid.render 并发调用不安全，
  // 必须逐张 await）。autoDark=false 时固定主题，完全不挂载监听。
  if (autoDark) {
    let lastDark = isDark()
    const observer = new MutationObserver(() => {
      const dark = isDark()
      if (dark !== lastDark) {
        lastDark = dark
        mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: theme() })
        void renderAll()
      }
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  }
}

// 空导出：把本文件标成 ES 模块——顶层 await 需要（tsc）；对 Vite 打包无影响
export {}
