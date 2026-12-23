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

function boot(): void {
  bootThemeSwitch()
  bootRouter()
  bootSidebarNav()
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot)
} else {
  boot()
}
