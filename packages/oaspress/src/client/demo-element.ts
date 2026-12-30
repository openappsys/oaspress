/**
 * `<oaspress-demo>`：示例容器元素（站点侧定义）。
 *
 * 构建期框架已把示例源码注入 `data-source`（base64，内联脚本标签已剔除）、
 * 脚本标签体注入 `data-script-source`（base64）+ 语言标记 `data-script-lang`
 * （ts / js，缺省 js）；运行期负责壳（标题栏 + 源码开关），源码展示与复制
 * 交给 oas-code（HTML 块 + 脚本块，有脚本时两块都渲染），预览区 = 原有子节点
 * 包一层 `.demo-body` 内距容器（子元素保持自然 display，不做 block 化）。
 * 文案按当前 `<html lang>` 取词表（SPA 换页后新元素按新语言初始化）；
 * 未知语言回落英文。
 *
 * 懒加载：源码块 `<oas-code>` 在首次展开时按需加载组件后再创建插入
 * （首屏静态依赖不含 oas-code）；源码开关按钮 `<oas-button>` 元素先占位，
 * 由入口的内容组件扫描（ensureContentComponents）统一加载升级。
 *
 * 源码面板：每个 oas-code 各包一层 `.demo-panel`。双源码（HTML + 脚本）时
 * 工具条左侧渲染 tablist（HTML / TS(JS) 两个 tab，支持点击与左右方向键 /
 * Home / End，焦点与选中态一致）；单源码不渲染 tablist、面板直接可见。
 * 工具条右侧始终有「下载 HTML」按钮：把预览 HTML 与内联脚本拼装成完整
 * HTML 文档（脚本内 `</script` 统一转义防提前闭合）触发浏览器下载——保存
 * 后双击即可离线运行示例，零外网依赖、代码不外发。切换只改 hidden 与
 * ARIA 属性，绝不 remove / 重建 oas-code（保留高亮 DOM 与状态）。
 */

import { ensureCode } from './lazy-components.js'

interface DemoStrings {
  viewSource: string
  hideSource: string
  downloadHtml: string
  sourceTabsLabel: string
}

const DEMO_STRINGS: Record<string, DemoStrings> = {
  zh: {
    viewSource: '查看源码',
    hideSource: '隐藏源码',
    downloadHtml: '下载 HTML',
    sourceTabsLabel: '源码文件',
  },
  en: {
    viewSource: 'View source',
    hideSource: 'Hide source',
    downloadHtml: 'Download HTML',
    sourceTabsLabel: 'Source files',
  },
  ar: {
    viewSource: 'اعرض الشيفرة',
    hideSource: 'إخفِ الشيفرة',
    downloadHtml: 'تنزيل HTML',
    sourceTabsLabel: 'ملفات الشيفرة',
  },
}

function demoStrings(): DemoStrings {
  const lang = document.documentElement.lang.trim()
  if (lang in DEMO_STRINGS) return DEMO_STRINGS[lang]!
  const base = lang.split('-')[0] ?? ''
  if (base in DEMO_STRINGS) return DEMO_STRINGS[base]!
  return DEMO_STRINGS.en!
}

/** base64（UTF-8 安全）→ 文本；空值 / 解码失败返回空串。 */
function decodeSource(encoded: string): string {
  if (!encoded) return ''
  try {
    const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0))
    return new TextDecoder().decode(bytes)
  } catch {
    return ''
  }
}

/* ── 单文件 HTML 下载 ─────────────────────────────────────── */

/** 文本节点转义：& < >（title 用）。 */
function escapeHtmlText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** 属性值转义：& < > "（lang 属性用）。 */
function escapeHtmlAttr(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** 防闭合匹配（拼接构造避免源码里出现字面闭合标签）：`</script`（大小写不敏感）。 */
const SCRIPT_CLOSE_RE = new RegExp('</' + 'script', 'gi')

/**
 * 拼装可离线双击直接运行的完整 HTML 文档：
 * 预览 HTML 原样 + 内联脚本包进 `<script>`（脚本源里的 `</script` 全部转义成
 * `<\/script`，浏览器执行时该序列就是字面 `</script` 文本，不会提前闭合标签）。
 */
function buildStandaloneHtml(source: string, scriptSource: string, title: string): string {
  const lang = document.documentElement.lang || 'en'
  const safeTitle = escapeHtmlText(title !== '' ? title : 'OASPress Demo')
  let html =
    '<!doctype html>\n' +
    '<html lang="' +
    escapeHtmlAttr(lang) +
    '">\n' +
    '<head>\n' +
    '<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '<title>' +
    safeTitle +
    '</title>\n' +
    '</head>\n' +
    '<body>\n' +
    source
  if (scriptSource !== '') {
    const escaped = scriptSource.replace(SCRIPT_CLOSE_RE, '<' + '\\' + '/script')
    html += '\n<script>\n' + escaped + '\n</script>'
  }
  html += '\n</body>\n</html>\n'
  return html
}

/** title → 文件名 slug：转小写、连续非 ASCII 字母数字字符合并为一个 `-`、去首尾 `-`；空则回退。 */
function downloadFilename(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return (slug === '' ? 'oaspress-demo' : slug) + '.html'
}

/** Blob + 临时 `<a download>` 触发浏览器下载；延迟回收 objectURL 确保浏览器已捕获。 */
function triggerDownload(html: string, filename: string): void {
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/* ── 元素定义 ─────────────────────────────────────────────── */

/** tab / panel 唯一 id 自增序号（页面可能有多份双源码示例）。 */
let demoTabSeq = 0

export function defineDocsDemoElement(): void {
  if (customElements.get('oaspress-demo')) return

  class DocsDemoElement extends HTMLElement {
    connectedCallback(): void {
      if (this.dataset.booted === '1') return
      this.dataset.booted = '1'

      const strings = demoStrings()
      const title = this.getAttribute('title') ?? ''
      const source = decodeSource(this.getAttribute('data-source') ?? '')
      const scriptSource = decodeSource(this.getAttribute('data-script-source') ?? '')
      const scriptLang =
        this.getAttribute('data-script-lang') === 'ts' ? 'ts' : 'js'

      const header = document.createElement('div')
      header.className = 'demo-header'

      const label = document.createElement('span')
      label.className = 'demo-title'
      label.textContent = title

      const toggle = document.createElement('oas-button') as HTMLElement
      toggle.setAttribute('size', 'small')
      toggle.textContent = source || scriptSource ? strings.viewSource : ''

      header.append(label, toggle)

      const sourceWrap = document.createElement('div')
      sourceWrap.className = 'demo-source'
      sourceWrap.hidden = true
      // 源码开关为 disclosure 控件：aria-expanded 反映展开态。不挂 aria-controls：
      // 开关（oas-button shadow）与源码容器（本元素 shadow）分属不同 shadow 树，
      // 跨树 IDREF 任何阅读器都解析不到（axe 判 aria-valid-attr-value）；WAI-APG
      // disclosure 模式中 aria-controls 本就是可选项。
      toggle.setAttribute('aria-expanded', 'false')

      // 源码块构建：首次展开时按需加载 oas-code 组件后再创建插入（保证渲染即
      // 升级态，无「未升级裸文本」窗口）；构建结果缓存，收起再展开不重复创建。
      // 每个 oas-code 各包一层 .demo-panel（tab 面板）；双源码加 tablist 工具条
      let codeBuilt = false
      const buildCodeBlocks = (): void => {
        if (codeBuilt) return
        codeBuilt = true

        const makePanel = (language: string, codeText: string): HTMLElement => {
          const panel = document.createElement('div')
          panel.className = 'demo-panel'
          const code = document.createElement('oas-code') as HTMLElement
          code.setAttribute('language', language)
          code.setAttribute('copyable', '')
          code.setAttribute('code', codeText)
          panel.append(code)
          return panel
        }
        const panelHtml = source !== '' ? makePanel('html', source) : null
        const panelScript = scriptSource !== '' ? makePanel(scriptLang, scriptSource) : null

        // 工具条：左 tablist（仅双源码）+ 右「下载 HTML」按钮；单源码整体右对齐
        const bar = document.createElement('div')
        bar.className = 'demo-source-bar'
        if (panelHtml !== null && panelScript !== null) {
          const seq = ++demoTabSeq
          const tablist = document.createElement('div')
          tablist.className = 'demo-source-tabs'
          tablist.setAttribute('role', 'tablist')
          tablist.setAttribute('aria-label', strings.sourceTabsLabel)

          const tabDefs = [
            { label: 'HTML', panel: panelHtml },
            { label: scriptLang === 'ts' ? 'TS' : 'JS', panel: panelScript },
          ]
          const tabs: HTMLButtonElement[] = []
          tabDefs.forEach((def, index) => {
            const tab = document.createElement('button')
            tab.type = 'button'
            tab.setAttribute('role', 'tab')
            tab.id = `oas-demo-tab-${seq}-${index}`
            def.panel.id = `oas-demo-panel-${seq}-${index}`
            def.panel.setAttribute('role', 'tabpanel')
            def.panel.setAttribute('aria-labelledby', tab.id)
            tab.setAttribute('aria-controls', def.panel.id)
            tab.textContent = def.label
            tablist.append(tab)
            tabs.push(tab)
          })
          bar.append(tablist)

          // 激活目标 tab：只切 hidden 与 ARIA 属性（oas-code 绝不重建）；
          // focus 为 true 时焦点跟随（自动激活模式）
          const activate = (index: number, focus = false): void => {
            tabs.forEach((tab, i) => {
              const active = i === index
              tab.setAttribute('aria-selected', active ? 'true' : 'false')
              tab.tabIndex = active ? 0 : -1
              tabDefs[i]!.panel.hidden = !active
              if (active && focus) tab.focus()
            })
          }
          tabs.forEach((tab, index) => {
            tab.addEventListener('click', () => {
              activate(index)
            })
            tab.addEventListener('keydown', (event) => {
              const key = (event as KeyboardEvent).key
              let target: number | null = null
              if (key === 'ArrowLeft') target = index === 0 ? tabs.length - 1 : index - 1
              else if (key === 'ArrowRight') target = index === tabs.length - 1 ? 0 : index + 1
              else if (key === 'Home') target = 0
              else if (key === 'End') target = tabs.length - 1
              if (target !== null) {
                event.preventDefault()
                activate(target, true)
              }
            })
          })
          activate(0) // 初始激活 HTML tab
        } else {
          bar.classList.add('demo-source-bar-single')
        }

        const downloadBtn = document.createElement('button')
        downloadBtn.type = 'button'
        downloadBtn.className = 'demo-download'
        downloadBtn.textContent = strings.downloadHtml
        downloadBtn.addEventListener('click', () => {
          triggerDownload(buildStandaloneHtml(source, scriptSource, title), downloadFilename(title))
        })
        bar.append(downloadBtn)

        sourceWrap.append(bar)
        if (panelHtml !== null) sourceWrap.append(panelHtml)
        if (panelScript !== null) sourceWrap.append(panelScript)
      }

      toggle.addEventListener('click', () => {
        const show = sourceWrap.hidden
        if (show && !codeBuilt) {
          toggle.textContent = strings.hideSource
          void ensureCode().then(() => {
            buildCodeBlocks()
            sourceWrap.hidden = false
            toggle.setAttribute('aria-expanded', 'true')
          })
          return
        }
        sourceWrap.hidden = !show
        toggle.textContent = show ? strings.hideSource : strings.viewSource
        toggle.setAttribute('aria-expanded', show ? 'true' : 'false')
      })

      // 预览区包一层 .demo-body（内距容器）：原有子节点不再被基线强制 block 化——
      // 行内 / 并排布局交还作者（并排组件无需再人工包 flex 容器），内距在容器层
      // 统一提供；升级发生在解析完成后，此处搬移节点不影响已执行的内联脚本
      const body = document.createElement('div')
      body.className = 'demo-body'
      while (this.firstChild) body.append(this.firstChild)
      this.append(header)
      this.append(body)
      this.append(sourceWrap)
    }
  }

  customElements.define('oaspress-demo', DocsDemoElement)
}
