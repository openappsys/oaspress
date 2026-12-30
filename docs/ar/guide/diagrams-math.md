---
title: المخططات والصيغ الرياضية
description: الوصفة الرسمية لدمج مخططات Mermaid (تحميل على العميل عند الحاجة) والصيغ الرياضية KaTeX (تصيير SSR وقت البناء، بلا JavaScript على العميل) — وهذه الصفحة نفسها مثال حيّ
head:
  - - link
    - rel: stylesheet
      href: /katex/katex.min.css
  - - style
    - {}
    - |
      .docs-content .mermaid {
        display: flex;
        justify-content: center;
        overflow-x: auto;
        white-space: pre;
        padding: 0.5rem 0;
      }
      .docs-content .mermaid svg {
        max-width: 100%;
        height: auto;
      }
---

# المخططات والصيغ الرياضية

وعد oaspress بـ«صفر إطار عمل على العميل» لا يستثني المحتوى الغني، والدمج الرسمي يأتي بشكلين:

- **مخططات Mermaid ← تحميل على العميل عند الحاجة**: تصيّر SSR حاوية نائبة (div) مع شيفرة المصدر مهرَّبة ومضمَّنة؛ سكربت العميل يُحمَّل فقط في الصفحات التي تشير إليه، ومحرّك mermaid يُقسَّم عبر `import()` الديناميكي ويُجلب عند أول تصيير — فيبقى وعد الصفر-تشغيل سليمًا؛
- **صيغ KaTeX ← SSR وقت البناء**: تُصيَّر الصيغ أثناء `build` إلى HTML وCSS ساكنين (مع مخرجات MathML لإمكانية الوصول) عبر إضافة markdown-it — فتحمل الصفحات **صفر JavaScript للصيغ**، وهي الصيغة المثلى للصفر-تشغيل.

هذه الصفحة نفسها مثال حيّ مُصيَّر بالوصفة ذاتها: المخططان والصيغتان أدناه من تطبيق هذا الموقع الفعلي (dogfooding).

## مثال حيّ: المخططات

```mermaid alt="مخطط تدفق قرار تسجيل الدخول"
flowchart TD
    A[Start] --> B{Is logged in?}
    B -->|Yes| C[Dashboard]
    B -->|No| D[Login page]
    D --> C
```

```mermaid alt="مخطط تسلسل طلب البيانات"
sequenceDiagram
    participant U as User
    participant S as Server
    U->>S: Request data
    S-->>U: JSON response
    U->>S: Save changes
    S-->>U: 204 No Content
```

في بيئة بلا JavaScript (زواحف الويب أو تعطيل السكربتات) تتحول الحاويات النائبة أعلاه إلى نص مصدر المخطط المقروء — تدرّج وظيفي لا فراغ.

## مثال حيّ: الصيغ الرياضية

تُكتب الصيغ السطرية وسط النص بمحاذاة السطر: معادلة تكافؤ الكتلة والطاقة $E = mc^2$ مثال على ذلك.

صيغة على مستوى الكتلة (تكامل غاوس):

$$
\int_{-\infty}^{\infty} e^{-x^2} \, dx = \sqrt{\pi}
$$

لون محارف الصيغ يعتمد على `currentColor`، فيتبع لون نص الموقع في الوضع الداكن تلقائيًا (انظر [السمات](/guide/theming)) دون أي معالجة إضافية.

## لماذا هذان الشكلان

| | Mermaid | KaTeX |
| --- | --- | --- |
| وقت التصيير | على العميل عند الحاجة (وقت التشغيل) | SSR وقت البناء (مرة واحدة) |
| سبب الشكل | الناتج SVG معقد؛ توليده على العميل يحافظ على تتبّع الوضع الداكن والتفاعلات المستقبلية | الناتج تنضيد ساكن حتمي؛ إنجازه مرة واحدة وقت البناء هو الأرخص، والصفحة بلا JavaScript للصيغ |
| وعد الصفر-تشغيل | متوافق: سكربت الدخول <3KB يُحمَّل في الصفحات المشيرة فقط، وESM الخاص بـ mermaid يُقسَّم ويُجلب وقت التشغيل | الأفضل: CSS فقط وخطوط تُحمَّل عند الحاجة |
| الصفحات بلا مخططات / صيغ | صفر طلبات | صفر طلبات |
| نمط الفشل | تدهور وقت التشغيل (تحذير + إبقاء نص المصدر، لا تنكسر الصفحة) | اعتراض وقت البناء (خطأ الصياغة يُفشل البناء، فلا يُنشر شيء معطوب) |

## الخطوة 1: تثبيت الاعتماديات

```sh
pnpm add mermaid
pnpm add @vscode/markdown-it-katex
```

حزمة `katex` نفسها اعتمادية للإضافة ولا تحتاج تثبيتًا منفصلًا. الإصدارات المُتحقَّق منها: mermaid 13.0.0 و‏@vscode/markdown-it-katex 1.1.2 (يجلب katex ^0.16.4).

## الخطوة 2: تسجيل الإضافة وسياج mermaid (في `oaspress.config.ts`)

تُنفَّذ `markdown.config(md)` **بعد** كل القواعد المدمجة (بما فيها مُصيِّر تظليل الشيفرات المدمج)، لذا فالتجاوز آمن. وهذا هو التطبيق نفسه المستخدم في هذا الموقع حرفيًا:

```ts
import type { DocsConfig } from 'oaspress'
import katexPluginImport from '@vscode/markdown-it-katex'

// @vscode/markdown-it-katex is TS-compiled CJS (exports.default = fn):
// a Node ESM import yields the whole exports object; the real function sits on .default
const katexPlugin =
  typeof katexPluginImport === 'function'
    ? katexPluginImport
    : ((katexPluginImport as unknown as { default?: typeof katexPluginImport }).default ??
      katexPluginImport)

export default {
  // ...rest of the site config
  markdown: {
    config(md) {
      // KaTeX: $...$ inline / $$...$$ block rendered to static HTML at build time
      md.use(katexPlugin)

      // Mermaid: keep the built-in fence renderer (code highlight); non-mermaid
      // fences fall through untouched. Forward via the standard renderer-rule
      // signature (markdown-it 15 types env with an index-signature constraint —
      // rebuilding the args from the md instance fails to typecheck)
      const defaultFence = md.renderer.rules.fence
      md.renderer.rules.fence = (tokens, idx, options, env, self) => {
        const token = tokens[idx]!
        const lang = token.info.trim().split(/\s+/)[0] ?? ''
        if (lang !== 'mermaid' || !defaultFence) {
          return defaultFence
            ? defaultFence(tokens, idx, options, env, self)
            : self.renderToken(tokens, idx, options)
        }
        // Escape the source and inline it into a placeholder div: without JS it
        // shows readable source text; the client replaces it with an <svg>
        const source = md.utils.escapeHtml(token.content)
        return `<div class="mermaid">${source}</div>\n`
      }
    },
  },
} satisfies DocsConfig
```

نقاط أساسية: الشيفرة داخل الحاوية النائبة تُهرَّب عبر `md.utils.escapeHtml` وتُضمَّن سطريًا؛ بعد تحليل المتصفح لها يكون `textContent` هو النص الأصلي؛ والحاوية بلا `<a href>` فلا تتأثر فحوصات الروابط الميتة. تفاصيل حقل `markdown` تجدها في [مرجع الإعدادات](/guide/configuration).

## الخطوة 3: تصيير mermaid عند الحاجة عبر سكربت الصفحة

أنشئ `assets/scripts/mermaid-render.ts` (آلية سكربتات الصفحات في [كتابة الصفحات](/guide/authoring)):

```ts
/**
 * Mermaid 按需渲染（页面级模块脚本配方）。
 * 脚本本体 <3KB，仅在被 <script src> 引用的页面加载；mermaid ESM 经动态 import
 * 拆为独立 chunk，首次执行到 import() 时才请求。无 mermaid 的页面零请求。
 * 暗色主题：oaspress 主题态由 html.dark class 承载，MutationObserver 监听后重渲染。
 * 失败模式（devWarn）：parse 校验失败 console.warn 并保留源码文本，不炸页。
 * 接入教程见 /guide/diagrams-math。
 */

const nodes = Array.from(document.querySelectorAll<HTMLElement>('div.mermaid'))
if (nodes.length > 0) {
  const { default: mermaid } = await import('mermaid')

  const isDark = (): boolean => document.documentElement.classList.contains('dark')
  const theme = (): 'dark' | 'default' => (isDark() ? 'dark' : 'default')

  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: theme() })

  let renderSeq = 0

  // 原始源码缓存：首次渲染后占位 div 里已是 svg，重渲染（主题切换）时
  // textContent 读到的会是 svg 内文本而非源码——首渲染前缓存一份
  const sources = new Map<HTMLElement, string>()
  const sourceOf = (node: HTMLElement): string => {
    let s = sources.get(node)
    if (s === undefined) {
      // SSR 占位里是 HTML 转义后的源码，浏览器解析后 textContent 即原文
      s = node.textContent ?? ''
      sources.set(node, s)
    }
    return s
  }

  const renderOne = async (node: HTMLElement): Promise<void> => {
    const source = sourceOf(node)
    try {
      const ok = await mermaid.parse(source, { suppressErrors: true }).catch(() => false)
      if (ok === false) {
        console.warn(
          '[mermaid] 图表语法错误，已保留源码文本（页面其余内容不受影响）:',
          source.split('\n')[0]?.slice(0, 60) ?? '(空)',
        )
        return
      }
      const { svg } = await mermaid.render(`oas-mermaid-${++renderSeq}`, source)
      node.innerHTML = svg
      // 无障碍可及名：mermaid 产物 svg 带 role="img" 但无替代文本（axe svg-img-alt），
      // 渲染后统一注入 <title>——优先取占位 div 的 data-alt（围栏行 alt="…" 声明，
      // 见 /guide/diagrams-math），缺省回退「图表 + 类型」。
      const svgEl = node.querySelector('svg')
      if (svgEl && svgEl.querySelector('title') === null) {
        const alt = node.dataset.alt?.trim()
        const kind = svgEl.getAttribute('aria-roledescription') ?? 'chart'
        const title = document.createElementNS('http://www.w3.org/2000/svg', 'title')
        title.textContent = alt && alt !== '' ? alt : `图表：${kind}`
        svgEl.insertBefore(title, svgEl.firstChild)
      }
      // 标记渲染完成 + 当时主题（dark/default），供主题切换后的重渲染同步与测试探针等待
      node.dataset.mermaidRendered = theme()
    } catch (err) {
      // 渲染期意外失败同样降级为源码文本，不炸页面
      console.warn('[mermaid] 渲染失败，已保留源码文本:', err)
    }
  }

  const renderAll = async (): Promise<void> => {
    for (const node of nodes) await renderOne(node)
  }

  await renderAll()

  // 暗色切换 → 主题变化 → 串行清空重渲染（mermaid 不支持运行时换 theme 重入，直接重画；
  // mermaid.render 并发调用不安全，必须逐张 await）
  let lastDark = isDark()
  const observer = new MutationObserver(() => {
    const dark = isDark()
    if (dark !== lastDark) {
      lastDark = dark
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: theme() })
      void renderAll()
    }
  })
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
}

// 空导出：把本文件标成 ES 模块——顶层 await 需要（tsc）；对 Vite 打包无影响
export {}
```

أشر إليه في نهاية متن الصفحات التي تحتاج مخططات (وسم `<script src>` لا يظهر إلا في الصفحات التي تحتاج mermaid فعلًا — تُجمَّع السكربتات وتُحزَّم حسب إشارة كل صفحة، وهذا أول مستويات «عند الحاجة»؛ تعيد البناء كتابته بمسار منتج مُبهم بالتجزئة، ويعاد تنفيذه عند تنقّل SPA مع إعادة بناء منطقة المحتوى، وتُحزَّم مرة واحدة مهما تعددت الصفحات المشيرة):

````md
```mermaid
flowchart TD
    A[Start] --> B[End]
```

<script type="module" src="/assets/scripts/mermaid-render.ts"></script>
````

أنماط مقترحة للحاوية النائبة (توسيط + تمرير أفقي عند الفيض + أسطر مقروءة في حالة نص المصدر بلا JS):

```css
.docs-content .mermaid {
  display: flex;
  justify-content: center;
  overflow-x: auto;
  white-space: pre;
  padding: 0.5rem 0;
}
.docs-content .mermaid svg {
  max-width: 100%;
  height: auto;
}
```

## الخطوة 4: وضع ملفات KaTeX في `public/katex/`

انسخ CSS وخطوط katex إلى مجلد `public/` لموقعك (katex اعتمادية للإضافة؛ تحت pnpm تجدها في `node_modules/.pnpm` بجذر المستودع):

```powershell
# PowerShell (run at the workspace root; standalone projects drop the workspace part)
$k = Get-ChildItem node_modules\.pnpm -Filter 'katex@*' -Directory | Select-Object -First 1 -ExpandProperty Name
New-Item -ItemType Directory -Force -Path public\katex | Out-Null
Copy-Item "node_modules\.pnpm\$k\node_modules\katex\dist\katex.min.css" public\katex\
Copy-Item "node_modules\.pnpm\$k\node_modules\katex\dist\fonts" public\katex\fonts -Recurse
```

```sh
# sh
K=$(ls -d node_modules/.pnpm/katex@*/node_modules/katex/dist | head -n1)
mkdir -p public/katex
cp "$K/katex.min.css" public/katex/
cp -r "$K/fonts" public/katex/fonts
```

انسخ مجموعة الخطوط كاملة: تصريحات font-face في CSS تُحمَّل عند الحاجة، وصفحة الصيغ تجلب عادة نحو 4 ملفات woff2 فقط؛ ومسارات الخطوط داخل CSS نسبية إلى `fonts/`، فنسخ بنية المجلد كما هي لا يحتاج تعديل CSS.

## الخطوة 5: حقن أنماط KaTeX عبر head في frontmatter

ضع رابط الأنماط في `head` على مستوى **الصفحة** (لا مستوى الإعدادات): صفحات الصيغ فقط تحقن CSS، والصفحات بلا صيغ تجلب صفر موارد KaTeX. ⚠️ عنصر head هو **مصفوفة `[tag, attrs, content]`** وليس كائنًا — الشكل الكائني يتخطاه مُنقّي head بصمت (انظر المشكلة 2 أدناه):

```yaml
---
title: صفحة الصيغ الخاصة بي
head:
  - - link
    - rel: stylesheet
      href: /katex/katex.min.css
---
```

## مشكلات شائعة

**المشكلة 1: إضافة KaTeX من نوع CJS — فُكّ `.default` قبل `use`.** الحزمة `@vscode/markdown-it-katex` مُترجَمة من TS إلى CJS: الاستيراد عبر ESM في Node يعيد كائن exports كاملًا، واستدعاء `md.use(القيمة المستوردة)` مباشرةً يفشل مع `plugin.apply is not a function`. طريقة الفكّ في أول شيفرات الخطوة 2.

**المشكلة 2: `head` في frontmatter على شكل مصفوفة — الشكل الكائني يفشل بصمت.** شكل العنصر هو `[tag, attrs?, content?]`؛ وكتابته `{ tag: 'link', attrs: {...} }` يتخطاها مُنقّي head **دون أي خطأ**، فلا يصل link إلى الناتج أبدًا. الشكل الصحيح هو مصفوفة القوائم المتداخلة في YAML الخطوة 5.

## أنماط الفشل

- **KaTeX: اعتراض وقت البناء.** الإضافة تعتمد `throwOnError` افتراضيًا — خطأ إملائي في ماكرو أو خطأ صياغة يرمي استثناءً أثناء `build`، فلا يمكن نشر موقع معطوب؛ أصلح ثم أعد البناء.
- **Mermaid: تدهور وقت التشغيل (devWarn).** المخطط الذي يفشل في `parse` (`suppressErrors: true`) يسجّل `console.warn` بملخص السطر الأول لتحديد موقعه؛ الحاوية النائبة تبقي نص المصدر المقروء وبقية الصفحة لا تتأثر؛ والرمي غير المتوقع في `render` يُلتقط ويُتدهور بالطريقة نفسها (شبكة أمان مزدوجة).
- **تبديل السمة:** لا يستطيع mermaid إعادة تلوين المخططات المصيَّرة وقت التشغيل — راقب تغيّر صنف `html.dark` (الطريقة التي يحمل بها oaspress حالة السمة)، ثم أعد `initialize` وأعد رسم الدفعة كاملة؛ و`mermaid.render` ليس آمنًا للتزامن فانتظر دائمًا مخططًا واحدًا في كل مرة؛ وخزّن المصدر قبل أول تصيير (بعدها تحمل الحاوية النائبة svg، وإعادة قراءة `textContent` تعيد نص svg الداخلي فتفشل المعالجة زورًا).

للمزيد: [مرجع الإعدادات](/guide/configuration) (حقل `markdown`)، [كتابة الصفحات](/guide/authoring) (سكربتات الصفحات وآلية الموارد)، [السمات](/guide/theming) (متغيرات الوضع الداكن وحالة السمة).

<script type="module" src="/assets/scripts/mermaid-render.ts"></script>
