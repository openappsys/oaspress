/**
 * 顶栏图标外观（主题太阳 / 月亮、语言地球）的内联 SVG 纯常量。
 * 构建期（layout.ts）与浏览器（client.ts）共用；不碰 DOM、不依赖运行时查表，
 * SSR 首帧即稳定显示、无图标闪烁。颜色走 currentColor，随主题 token 自动适配暗色。
 */

/** 太阳（浅色主题图标）：中心圆 + 8 条均匀放射短线（0°/45°/…，内径 4.3 外径 6.1）。 */
export const SUN_ICON_SVG =
  '<svg viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
  '<circle cx="8" cy="8" r="2.8"/>' +
  '<path d="M12.3 8h1.8M11 11l1.3 1.3M8 12.3v1.8M5 11l-1.3 1.3M3.7 8H1.9M5 5L3.7 3.7M8 3.7V1.9M11 5l1.3-1.3"/>' +
  '</svg>'

/** 月亮（深色主题图标）：实心饱满弯月（外弧半径 5、内凹弧半径 3.9，弧口朝右上）。 */
export const MOON_ICON_SVG =
  '<svg viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
  '<path d="M12.8 8.6A5 5 0 1 1 7.3 3.1A3.9 3.9 0 1 0 12.8 8.6Z" fill="currentColor" stroke="none"/>' +
  '</svg>'

/** 语言（地球经线）：外圆 + 纵向经线椭圆 + 横赤道线。 */
export const LANG_ICON_SVG =
  '<svg viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
  '<circle cx="8" cy="8" r="5.5"/>' +
  '<ellipse cx="8" cy="8" rx="2.4" ry="5.5"/>' +
  '<path d="M2.5 8h11"/>' +
  '</svg>'
