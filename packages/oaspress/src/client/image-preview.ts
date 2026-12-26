/**
 * 正文图片渐进增强：Markdown / 自定义 HTML 页的正文图片点击放大预览。
 *
 * 架构（SSR 优先）：
 * - SSR 直出保持原生 `<img src alt>`：无 JS 用户直接看到图片（MPA 降级完整）、
 *   首帧立即显示不空白，Pagefind / 爬虫拿到的也是原生 img；
 * - 浏览器端在 `oas-image` 组件模块加载完成后，把合格的原生 `<img>` 原位替换为
 *   `<oas-image preview>`（`img.replaceWith` 同帧完成，无空白闪烁）。之所以不能
 *   在 HTML 里直接输出 `<oas-image>`：组件的 `<img>` 渲染在 Shadow DOM 内，
 *   未升级时宿主里无图可见，无 JS 浏览器完全看不到图片。
 *
 * 分包纪律：`@oas-ui/ui/data/image` 只经 `ensureImage()` 的动态 import 加载
 * （共享去重 Promise），不进首屏静态依赖图——无图片的页面零额外 JS 下载；
 * `enhanceContentImages` 在没有任何合格图片时直接返回、不发起模块加载。
 *
 * 接管边界（不合格图一律保持原生行为）：
 * - 包在链接里的图（`closest('a')` 非 null）：保留链接导航行为，不被预览劫持；
 * - 示例块内的图（`closest('oaspress-demo')` 非 null）：示例自身交互不被接管；
 * - 代码块容器内的图（`closest('.docs-code-block')` 非 null）：防御性排除；
 * - 首页 hero 横幅图（`closest('.docs-hero-media')` 非 null）：横幅有专属版式
 *   规则（`.docs-hero-media img` 边框圆角），不是正文配图，替换后该规则失配
 *   会造成视觉回归，保持原生。
 */

/** 正文图片选择范围：`main.docs-content` 内的原生 `<img>`（自定义 HTML 页的正文同样在 `.docs-content` 内）。 */
const CONTENT_IMAGE_SELECTOR = 'main.docs-content img'

/** 增强后的宿主统一类名（基线样式按它给块级展示 / 容器限宽 / zoom 光标）。 */
export const ENHANCED_IMAGE_CLASS = 'docs-md-image'

/** 已处理过的图片（入队即记录，替换成功 / 失败 / 跳过都不再重试，防死循环）。 */
const processedImages = new WeakSet<HTMLImageElement>()

let imagePromise: Promise<void> | null = null
/** `<oas-image>`：正文图片点击预览（动态 import 分包，整个会话只加载一次）。 */
export function ensureImage(): Promise<void> {
  imagePromise ??= import('@oas-ui/ui/data/image').then(() => undefined)
  return imagePromise
}

/** 单张图片是否合格可接管（不含「已处理」判定，入队前单独检查）。 */
function isEnhanceable(img: HTMLImageElement): boolean {
  // 无 src 的占位图没有预览对象
  if (!img.getAttribute('src')) return false
  if (img.closest('a') !== null) return false
  if (img.closest('oaspress-demo') !== null) return false
  if (img.closest('.docs-code-block') !== null) return false
  if (img.closest('.docs-hero-media') !== null) return false
  return true
}

/**
 * 收集当前待接管的正文图片：命中即先记入 WeakSet 再返回（异步加载期间即便
 * after-swap 重扫也不会把同一张图重复入队）。
 */
function collectImages(root: ParentNode): HTMLImageElement[] {
  const pending: HTMLImageElement[] = []
  for (const img of root.querySelectorAll<HTMLImageElement>(CONTENT_IMAGE_SELECTOR)) {
    if (processedImages.has(img) || !isEnhanceable(img)) continue
    processedImages.add(img)
    pending.push(img)
  }
  return pending
}

/**
 * 把一张原生 `<img>` 原位替换为 `<oas-image preview>`：
 * - `src` 恒复制（`alt` / `title` / `width` / `height` 有则复制——width/height
 *   属性组件会应用到 Shadow 内 `<img>`，替换前后尺寸一致）；
 * - 原生 `loading="lazy"` 映射为组件的 `lazy` 属性（语义一致）；
 * - 原 `class` 全量保留（页面自定义类不失效）并追加统一类 `docs-md-image`，
 *   内联 `style` 原样复制（用户自定义尺寸等）；
 * - 不设 `preview-src-list`：单图独立预览，不跨图串联成图集翻页。
 */
function replaceWithPreviewImage(img: HTMLImageElement): void {
  const oasImg = document.createElement('oas-image')
  oasImg.setAttribute('src', img.getAttribute('src') ?? '')
  oasImg.setAttribute('preview', '')
  const alt = img.getAttribute('alt')
  if (alt !== null) oasImg.setAttribute('alt', alt)
  const title = img.getAttribute('title')
  if (title !== null) oasImg.setAttribute('title', title)
  for (const size of ['width', 'height'] as const) {
    const value = img.getAttribute(size)
    if (value !== null) oasImg.setAttribute(size, value)
  }
  if (img.getAttribute('loading') === 'lazy') oasImg.setAttribute('lazy', '')
  const className = img.getAttribute('class')
  if (className) oasImg.setAttribute('class', `${className} ${ENHANCED_IMAGE_CLASS}`)
  else oasImg.classList.add(ENHANCED_IMAGE_CLASS)
  const style = img.getAttribute('style')
  if (style) oasImg.setAttribute('style', style)
  img.replaceWith(oasImg)
}

/**
 * 扫描 root 并把合格的原生正文 `<img>` 原位替换为 `<oas-image preview>`。
 * 无合格图片时直接返回（不加载 image 组件 chunk）；有图片时先等模块就绪，
 * 再对**仍挂在文档里且仍是 `<img>`** 的节点同步替换——异步加载期间用户可能已
 * SPA 换页，旧 img 已脱离文档（死节点）则跳过。模块加载失败按渐进增强降级：
 * 原生 `<img>` 原样保留，不影响站点其余客户端功能。
 */
export function enhanceContentImages(root: ParentNode): Promise<void> {
  const pending = collectImages(root)
  if (pending.length === 0) return Promise.resolve()
  const replace = (): void => {
    for (const img of pending) {
      if (!img.isConnected || img.tagName !== 'IMG') continue
      replaceWithPreviewImage(img)
    }
  }
  return ensureImage().then(replace, () => {
    // 组件模块加载失败：保持原生 img（SSR 基线本来可见可读，仅无点击预览）
  })
}
