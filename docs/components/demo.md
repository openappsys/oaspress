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

## 代码块

代码围栏在构建期由 Shiki 高亮为静态 HTML，浅色 / 暗色双主题跟随站点主题切换：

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

## 交互演示

下方示例由 `<oaspress-demo>` 包裹。构建期框架把示例源码捕获并注入
`data-source` 属性，点「查看源码」即可对照（源码展示与复制由 `oas-code` 承担）。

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

## 目录与导航

右侧是本页目录（h2 / h3 自动提取），左侧边栏高亮当前页，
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
