/**
 * `<oaspress-demo>`：示例容器元素（站点侧定义）。
 *
 * 构建期框架已把示例源码注入 `data-source`（base64）；运行期只负责壳
 * （标题栏 + 源码开关），源码展示与复制交给 oas-code，预览区是原有子节点。
 */

export function defineDocsDemoElement(): void {
  if (customElements.get('oaspress-demo')) return

  class DocsDemoElement extends HTMLElement {
    connectedCallback(): void {
      if (this.dataset.booted === '1') return
      this.dataset.booted = '1'

      const title = this.getAttribute('title') ?? ''
      const encoded = this.getAttribute('data-source') ?? ''
      let source = ''
      if (encoded) {
        const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0))
        source = new TextDecoder().decode(bytes)
      }

      const header = document.createElement('div')
      header.className = 'demo-header'

      const label = document.createElement('span')
      label.className = 'demo-title'
      label.textContent = title

      const toggle = document.createElement('oas-button') as HTMLElement
      toggle.setAttribute('size', 'small')
      toggle.textContent = source ? '查看源码' : ''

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

      toggle.addEventListener('click', () => {
        const show = sourceWrap.hidden
        sourceWrap.hidden = !show
        toggle.textContent = show ? '隐藏源码' : '查看源码'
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
