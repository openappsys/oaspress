/**
 * 顶栏图标外观（主题太阳 / 月亮、语言「文A」翻译字形）的内联 SVG 纯常量。
 * 构建期（layout.ts）与浏览器（entry.ts）共用；不碰 DOM、不依赖运行时查表。
 * 主题双图标（.docs-theme-sun-icon / .docs-theme-moon-icon）由 layout.ts 在按钮内
 * 同出两个装饰性 SVG，显隐由 html.dark 纯 CSS 声明式切换（base.css）——首帧与
 * 客户端加载全程都不改写按钮 DOM，暗色刷新首帧即正确图标。颜色走 currentColor，
 * 随主题 token 自动适配暗色。
 */

/** 太阳（浅色主题图标）：中心圆 + 8 条均匀放射短线（0°/45°/…，内径 4.3 外径 6.1）。 */
export const SUN_ICON_SVG =
  '<svg class="docs-theme-sun-icon" viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
  '<circle cx="8" cy="8" r="2.8"/>' +
  '<path d="M12.3 8h1.8M11 11l1.3 1.3M8 12.3v1.8M5 11l-1.3 1.3M3.7 8H1.9M5 5L3.7 3.7M8 3.7V1.9M11 5l1.3-1.3"/>' +
  '</svg>'

/** 月亮（深色主题图标）：实心饱满弯月（外弧半径 5、内凹弧半径 3.9，弧口朝右上）。 */
export const MOON_ICON_SVG =
  '<svg class="docs-theme-moon-icon" viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
  '<path d="M12.8 8.6A5 5 0 1 1 7.3 3.1A3.9 3.9 0 1 0 12.8 8.6Z" fill="currentColor" stroke="none"/>' +
  '</svg>'

/**
 * 语言（「文A」翻译字形）：直接采用图标库内置 `translate` 图标的路径原画——
 * 「文」在上左、「A」在下右，语义直指语言文字切换；18px 小尺寸下笔画块面清晰。
 * 纯静态路径常量（不运行时查表、不向客户端打包整套图标集），内部 path 自带描边属性。
 */
export const LANG_ICON_SVG =
  '<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true" focusable="false">' +
  '<path d="M4.5 1.2 V2.2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
  '<path d="M1.5 3.6 H8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
  '<path d="M5.9 4.9 L1.7 10.3 M3.1 4.9 L7.3 10.3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
  '<path d="M9.8 14.5 L11.8 8.5 L13.8 14.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>' +
  '<path d="M10.7 12.4 H12.9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
  '</svg>'
