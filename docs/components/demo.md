---
title: 组件演示
description: 标题层级、内容容器、构建期代码高亮与 oas-ui 组件交互的完整演示
---

# 组件演示

这一页集中演示 markdown 管线的全部能力：标题层级、容器、代码高亮，
以及用 `<oaspress-demo>` 包裹的 oas-ui 组件交互示例。

## 内容容器

::: tip 提示
这是一个 **tip** 容器，由 `oas-alert type="info"` 渲染。
:::

::: warning 注意
这是一个 **warning** 容器，适合提醒读者留意的事项。
:::

::: danger 危险
这是一个 **danger** 容器，适合标注不可逆操作或重要风险。
:::

::: details 默认展开的细节
details 容器由 `oas-collapsible` 渲染，内容默认展开，点击标题可收起。
:::

### 嵌套容器

容器支持嵌套：`::: 名称` 开新容器，行首仅冒号的行关闭最内层容器（栈式配对，
内外层都用 `:::` 即可嵌套，外层写 `::::` 更多冒号也可）。容器内的列表、代码块
与其他容器都正常解析：

::: tip 外层提示
外层内容可以包含**格式化文本**、列表：

- 列表项一
- 列表项二

::: warning 内层注意
这是一个嵌套在 tip 内部的 warning 容器——按栈配对，互不干扰。
:::

外层容器在内层关闭后继续生效。
:::

## 代码块

代码围栏在构建期由 Shiki 高亮为静态 HTML，浅色 / 暗色双主题跟随站点主题切换。
每个代码块带顶部条：语言标签 + 复制按钮（点击后文案切换为「已复制」）。

```ts
// TypeScript 代码块：构建期高亮，前端不加载任何高亮器
export interface Greeting {
  name: string
  eager: boolean
}

export function greet(target: Greeting): string {
  const suffix = target.eager ? '！' : '。'
  return `你好，${target.name}${suffix}`
}
```

```html
<!-- HTML 代码块：自定义元素原样展示 -->
<oas-button type="primary">主要按钮</oas-button>
<oas-switch>深色模式</oas-switch>
```

### 行级语法

围栏 meta（语言名后空格分隔）与行尾注释标记两种写法：

**行高亮**——meta `{1,3-5}`（行号可混用逗号与区间）：

```ts {2,4-6}
const one = 1        // 常规行
const two = 2        // ← 高亮
const three = 3
const four = 4       // ← 高亮
const five = 5       // ← 高亮
const six = 6
```

**行聚焦**——meta `focus={2,4-5}`，聚焦行加底色标注：

```ts focus={2,4-5}
const a = 1
const b = 2          // ← 聚焦
const c = 3
const d = 4          // ← 聚焦
const e = 5          // ← 聚焦
```

注释标记写法（独占一行的标记作用于下一行；写在行尾作用于本行）：

```ts
const a = 1
// [!code highlight]
const b = 2 // [!code focus]
```

**diff 标记**——meta `diff` 时行首以 `+` / `-` 开头的行分别渲染增 / 删底色（内容原样保留）：

```ts diff
+const added = '新增行'
const unchanged = '保持不变'
-const removed = '删除行'
```

注释标记写法：行尾 `// [!code ++]` / `// [!code --]`（标记本身会被移除）：

```ts
const added = '新增行' // [!code ++]
const unchanged = '保持不变'
const removed = '删除行' // [!code --]
```

也可以按行号精确标注：`add={1,3}` / `remove={2}`。

**行号**——meta `line-numbers`（CSS counter 实现，构建期零 JS）。
行号列在横向滚动时固定可见（sticky 定位在代码区起侧，长行滚动也不滚走）：

```ts line-numbers
export function sum(values: number[]): number {
  let total = 0
  for (const value of values) total += value
  return total
}
const veryLongLine = '这一行非常长——把窗口收窄或在小屏上横向滚动代码区，左侧行号列保持固定可见，不会随内容一起滚走，背景与代码区同色、明暗主题各自适配。'
```

以上语法可组合使用，例如 ```` ```ts diff line-numbers {1,3} ````。

## 交互演示

下方示例由 `<oaspress-demo>` 包裹。构建期框架把示例源码捕获并注入
`data-source` 属性，点「查看源码」即可对照（源码展示与复制由 `oas-code` 承担）；
示例块内的**内联脚本**会同时被抽取为脚本源码——源码面板在 HTML 块之外
再渲染一个代码块（带语言标记与复制），脚本本身保留在预览区照常执行。

<oaspress-demo title="按钮与提示：点击按钮显示消息">
<oas-button id="demo-hello-btn" type="primary">点击我</oas-button>
<oas-alert id="demo-hello-alert" type="success" title="收到点击" hidden>按钮的原生 click 事件已触发，页面内联脚本把提示从隐藏切到可见。</oas-alert>
</oaspress-demo>

<oaspress-demo title="选项卡切换">
<oas-tabs active="a">
<oas-tab-panel label="用法" value="a">第一个面板：oas-tabs / oas-tab-panel 都来自 @oas-ui/ui，选中态由组件内部管理。</oas-tab-panel>
<oas-tab-panel label="属性" value="b">第二个面板：支持 label / value / disabled 属性，键盘方向键可切换。</oas-tab-panel>
</oas-tabs>
</oaspress-demo>

### 带脚本的示例

脚本直接写在示例块内（`<script>` 标签），构建期抽取为脚本源码：
初始加载执行、SPA 离开再回到本页时随内容区重建执行；
点「查看源码」可同时看到 HTML 与脚本两块源码。

<oaspress-demo title="点击计数：脚本写在示例块内">
<p>点击次数：<strong id="demo-script-count">0</strong></p>
<oas-button id="demo-script-btn" type="primary">再点一次</oas-button>
<script>
  var n = 0
  var btn = document.getElementById('demo-script-btn')
  var out = document.getElementById('demo-script-count')
  if (btn && out) {
    btn.addEventListener('click', function () {
      n += 1
      out.textContent = String(n)
    })
  }
</script>
</oaspress-demo>

## 目录与导航

右侧是本页目录（h2 / h3 自动提取，标题悬停出现锚点链接），左侧边栏高亮当前页，
页底为上一页 / 下一页链接——它们都来自 `oaspress.config.ts` 的 sidebar 配置。

<script>
(function () {
  var btn = document.getElementById('demo-hello-btn')
  var panel = document.getElementById('demo-hello-alert')
  if (btn && panel) {
    btn.addEventListener('click', function () {
      panel.hidden = false
    })
  }
})()
</script>
