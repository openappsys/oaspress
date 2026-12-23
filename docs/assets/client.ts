/**
 * 站点客户端入口：注册 oas-ui 组件、载入主题 token 与站点样式，
 * 接上壳层交互（主题切换、侧栏导航）与客户端路由（SPA 式换页）。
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
import '@oas-ui/ui/layout/sidebar'
import '@oas-ui/ui/form/switch'
import '@oas-ui/ui/data/code'
import '@oas-ui/ui/data/collapsible'
import '@oas-ui/theme'
import './site.css'
import { defineDocsDemoElement } from './demo-element.js'
import { bootRouter, navigateTo } from './router.js'

defineDocsDemoElement()

const THEME_KEY = 'oaspress:theme'

function isDark(): boolean {
  return document.documentElement.classList.contains('dark')
}

function applyTheme(dark: boolean): void {
  document.documentElement.classList.toggle('dark', dark)
  try {
    localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light')
  } catch {
    // 存储不可用时静默降级（仅本次会话生效）
  }
}

function bootThemeSwitch(): void {
  const sw = document.getElementById('docs-theme-switch')
  if (!sw) return
  if (isDark()) sw.setAttribute('checked', '')
  sw.addEventListener('oas-change', (event) => {
    const detail = (event as CustomEvent<{ checked?: boolean }>).detail
    applyTheme(detail?.checked ?? !isDark())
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

  const code = button.closest('.docs-code-block')?.querySelector('pre code')
  const ok = await copyText(code?.textContent ?? '')
  button.textContent = ok ? '已复制' : '复制失败'
  button.classList.toggle('copied', ok)
  button.dataset.copyTimer = String(
    window.setTimeout(() => {
      button.textContent = '复制'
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
  bootThemeSwitch()
  bootRouter()
  bootSidebarNav()
  bootCodeCopy()
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot)
} else {
  boot()
}
