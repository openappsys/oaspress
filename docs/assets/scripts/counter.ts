/**
 * 页面级模块脚本示例：由内容页通过
 * `<script type="module" src="/assets/scripts/counter.ts"></script>` 引用。
 *
 * dev 下由 Vite 直接服务（原生 ESM，可 import 依赖）；
 * build 时作为独立入口与客户端脚本并列打包（同样禁全量入口导入，
 * 只允许 @oas-ui/ui 子路径按需引入），
 * 正文里的 src 会被改写为带 hash 的页面相对产物路径；
 * SPA 换页后脚本随内容区重建执行。
 */

/** 演示块里需要绑定的元素（按钮是 oas-button 自定义元素，按 HTMLElement 判定）。 */
interface CounterElements {
  btn: HTMLElement
  count: HTMLElement
}

/** 定位演示块元素；不在当前页（或已被换页移除）时返回 null。 */
function resolveElements(): CounterElements | null {
  const btn = document.getElementById('module-counter-btn')
  const count = document.getElementById('module-counter-count')
  if (btn instanceof HTMLElement && count) {
    return { btn, count }
  }
  return null
}

/**
 * 计数标签按页面语言取值：zh 系（zh-CN / zh-Hant 等）用中文，`ar` 用阿语，
 * 其余（含 `en`）回落英文。`<html lang>` 由构建期写入，SPA 换页时同步，
 * 因此读 `document.documentElement.lang` 即可跟随当前页语言。
 */
function countLabel(): string {
  const lang = (document.documentElement.lang || '').toLowerCase()
  if (lang.startsWith('zh')) return '模块脚本计数：'
  if (lang.startsWith('ar')) return 'عداد الوحدة: '
  return 'Module script count: '
}

/** 计数文案（导出以便复用 / 测试）。 */
export function formatCount(value: number): string {
  return `${countLabel()}${value}`
}

/** 绑定按钮点击：每点一次计数 +1 并更新文案。 */
export function bootModuleCounter(): void {
  const elements = resolveElements()
  if (!elements) return
  let count = 0
  elements.btn.addEventListener('click', () => {
    count += 1
    elements.count.textContent = formatCount(count)
  })
}

bootModuleCounter()
