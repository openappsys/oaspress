/**
 * 站点客户端入口：注册 oas-ui 组件、载入主题 token 与站点样式，
 * 接上壳层交互（主题切换、侧栏导航）。零框架，仅原生自定义元素。
 */

import '@oas-ui/ui'
import '@oas-ui/theme'
import './site.css'
import { defineDocsDemoElement } from './demo-element.js'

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
      if (target.startsWith('/') && target !== location.pathname) {
        location.href = target
      }
    })
  }
}

function boot(): void {
  bootThemeSwitch()
  bootSidebarNav()
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot)
} else {
  boot()
}
