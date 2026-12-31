/**
 * oaspress-plugin-chart 的纯映射函数（围栏 JSON → oas-chart 元素属性）。
 *
 * 本包是**纯语法适配层**：把 ` ```chart ` 围栏方言（`{ "type"?, "data",
 * "options"?, ...自由键 }`）映射为 `<oas-chart>`（@oas-ui/ui 的自研 SVG
 * 图表组件，peer `@oas-ui/ui >=2.7.3`）的属性拆分结果——真正的解析、校验、
 * 渲染、主题与空态全部由组件自身完成，这里只做「JSON 形状 → 属性字符串」
 * 的形状搬运，无任何渲染与运行时职责。
 *
 * 映射规则：
 * - `type`：字符串（trim 后非空）→ 原样透传；缺失 / 非字符串 → null（元素
 *   不输出 type 属性，组件缺省 `'line'` 兜底）；
 * - `data`：普通对象 → `JSON.stringify`（由 index 层做属性转义后内联进
 *   `data="…"`）；缺失 / 非对象 → null（不输出属性，组件内建空态承接）；
 * - `options`：普通对象 → `JSON.stringify`（数据标签等开关走组件方言，
 *   如 `options.label: true` 一键开启常驻数据标签）；缺失 / 非对象 → null；
 * - 自由键：方言不锁定键集，未知键一律忽略（组件属性面没有对应承接位）。
 *
 * 坏 JSON 不抛：解析失败或根不是普通对象时返回 `{ ok: false, error }`，
 * 调用方（index.ts）降级输出错误块，绝不中断构建。
 */

/** 映射成功的结果：oas-chart 元素的属性拆分（null = 不输出该属性）。 */
export interface ChartElementSpec {
  /** 图型（围栏 `"type"`；null = 元素不输出 type 属性，组件缺省 line 兜底）。 */
  type: string | null
  /** data JSON 字符串（null = 不输出 data 属性，组件内建空态承接）。 */
  dataAttr: string | null
  /** options JSON 字符串（null = 不输出 options 属性）。 */
  optionsAttr: string | null
}

/** toChartElement 的结果：成功带属性拆分，失败带人类可读错误（不抛）。 */
export type ChartBlockResult =
  | { ok: true; spec: ChartElementSpec }
  | { ok: false; error: string }

const isPlainObj = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

/**
 * 围栏 JSON 原文 → oas-chart 元素属性拆分。
 * JSON.parse 失败或根不是普通对象时返回 `{ ok: false, error }`——调用方把
 * 该围栏降级为错误块，绝不抛异常炸构建。
 */
export function toChartElement(raw: string): ChartBlockResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return { ok: false, error: `图表配置 JSON 解析失败：${message}` }
  }
  if (!isPlainObj(parsed)) {
    return { ok: false, error: '图表配置必须是 JSON 对象（如 {"type":"bar","data":{...}}）' }
  }
  // type：字符串 trim 后非空才透传（组件 getAttr('type', 'line') 读属性字符串）
  const type = typeof parsed.type === 'string' && parsed.type.trim() !== '' ? parsed.type.trim() : null
  // data / options：普通对象才 stringify（index 层再做属性转义）；否则不输出属性
  const dataAttr = isPlainObj(parsed.data) ? JSON.stringify(parsed.data) : null
  const optionsAttr = isPlainObj(parsed.options) ? JSON.stringify(parsed.options) : null
  return { ok: true, spec: { type, dataAttr, optionsAttr } }
}
