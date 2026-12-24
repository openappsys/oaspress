/**
 * `<oaspress-demo>`：示例容器元素（站点侧定义）。
 *
 * 构建期框架已把示例源码注入 `data-source`（base64，内联脚本标签已剔除）、
 * 脚本标签体注入 `data-script-source`（base64）+ 语言标记 `data-script-lang`
 * （ts / js，缺省 js）；运行期负责壳（标题栏 + 源码开关），源码展示与复制
 * 交给 oas-code（HTML 块 + 脚本块，有脚本时两块都渲染），预览区是原有子节点。
 * 文案按当前 `<html lang>` 取词表（SPA 换页后新元素按新语言初始化）；
 * 未知语言回落英文。
 */

interface DemoStrings {
  viewSource: string
  hideSource: string
}

const DEMO_STRINGS: Record<string, DemoStrings> = {
  zh: { viewSource: '查看源码', hideSource: '隐藏源码' },
  en: { viewSource: 'View source', hideSource: 'Hide source' },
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
      if (source) {
        const code = document.createElement('oas-code') as HTMLElement
        code.setAttribute('language', 'html')
        code.setAttribute('copyable', '')
        code.setAttribute('code', source)
        sourceWrap.append(code)
      }
      if (scriptSource) {
        const scriptCode = document.createElement('oas-code') as HTMLElement
        scriptCode.setAttribute('language', scriptLang)
        scriptCode.setAttribute('copyable', '')
        scriptCode.setAttribute('code', scriptSource)
        sourceWrap.append(scriptCode)
      }

      toggle.addEventListener('click', () => {
        const show = sourceWrap.hidden
        sourceWrap.hidden = !show
        toggle.textContent = show ? strings.hideSource : strings.viewSource
      })

      if (this.firstChild) {
        this.insertBefore(header, this.firstChild)
      } else {
        this.append(header)
      }
      this.append(sourceWrap)
    }
  }

  customElements.define('oaspress-demo', DocsDemoElement)
}
