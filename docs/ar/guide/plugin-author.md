---
title: اكتب إضافتك الأولى
description: "اكتب إضافتك الأولى — عقد OaspressPlugin كاملًا: خمسة خطافات محتوى وثلاثة خطافات دورة حياة، إضافة مضمّنة في خمس دقائق، التغليف كحزمة npm، أربعة أنماط متقدمة، وملاحظات للمؤلفين"
---

# اكتب إضافتك الأولى

الإضافات هي عقد التوسعة الوحيد في oaspress: كائن عادي يحمل `name` اختياريًا ودوال خطاف اختيارية، يُوصَل عبر مصفوفة `plugins` في إعدادات الموقع. قدرتا المخططات والصيغ الرسميتان ([المخططات والصيغ الرياضية](/ar/guide/diagrams-math)) هي ذاتها أربع حزم إضافات. تقودك هذه الصفحة إلى كتابة إضافتك الخاصة من الصفر: شغّلها مضمّنةً أولًا، ثم غلّفها وانشرها، وأخيرًا استعرض أربعة أنماط خطافات متقدمة وملاحظات المؤلفين.

إذا كنت مترددًا بين «`markdown.config` أو `plugins`»، فاقرأ أولًا «كيف تختار آلية التوسعة» في [مرجع الإعدادات](/ar/guide/configuration): الحالات الخفيفة التي تمس تصيير markdown فقط توضع في `markdown.config` (خطاف داخل الإعدادات، يديره الموقع)؛ أما تركيب القدرات عبر خطافات متعددة (المحتوى + سكربتات العميل + head + الأصول) أو ما تريد نشره كحزمة npm فيمر عبر `plugins`.

## ما هي الإضافة

`OaspressPlugin` واجهة TypeScript‏ (`import type { OaspressPlugin } from 'oaspress'`)، وكل أعضائها اختياريون — الإضافة ليست سوى كائن عادي بـ `name` اختياري ودوال خطاف اختيارية. الخطافات الثمانية مجموعتان:

**خطافات قدرات المحتوى (خمسة):**

| الخطاف | التوقيع | ماذا يفعل |
| --- | --- | --- |
| `markdownIt` | `(md: MarkdownIt) => void` | توسعة تصيير markdown: تسجيل إضافات markdown-it، تجاوز قواعد التصيير، وسم `state.env`. يُنفَّذ بعد `markdown.config` الخاص بالموقع |
| `clientScripts` | `string[]` | سكربتات عميل تُدمج في حزمة عميل الموقع (بالترتيب ودون تكرار)، وتُحمَّل قبل مدخل الموقع |
| `head` | `HeadTag[]` | وسوم head ثابتة على مستوى الموقع، تُحقن في كل صفحة |
| `pageHead` | `(env) => HeadTag[] \| null` | head حسب الحاجة: يُستدعى بـ env الصفحة، وإرجاع `null` / `undefined` / قيمة غير مصفوفة يعني عدم الحقن في تلك الصفحة |
| `publicAssets` | `{ from, to }[]` | أدلة أصول ثابتة: تُنسخ بالكامل إلى `to` في جذر الناتج وقت البناء، ويخدمها وسيط dev على المسار نفسه |

**خطافات دورة الحياة (ثلاثة):**

| الخطاف | التوقيع | ماذا يفعل |
| --- | --- | --- |
| `transformHead` | `(ctx) => HeadTag[] \| void` (يقبل async) | الضبط النهائي لـ head كل صفحة، بعد `pageHead` وقبل `head` في frontmatter الصفحة |
| `transformHtml` | `(html, ctx) => string \| void` (يقبل async) | إعادة كتابة HTML الكامل لكل صفحة؛ وقت البناء تحدث قبل كتابة الملفات وفحص الروابط الميتة |
| `buildEnd` | `(ctx) => void \| Promise<void>` | يُنفَّذ مرة واحدة في نهاية `oaspress build` فقط (بعد كتابة النواتج واجتياز فحص الروابط الميتة)، ويناسب إنتاج RSS وغيره من ملفات إضافية |

أدنى شكل لكائن العقد يحتاج اسمًا فقط — هذه الإضافة الفارغة يمكن نسخها إلى مصفوفة `plugins` مباشرةً وستعمل (إثبات مباشر بأن كل الأعضاء اختيارية):

```ts
import type { OaspressPlugin } from 'oaspress'

const noop: OaspressPlugin = { name: 'noop' }
```

ثلاث دلالات تنفيذ تسري على كل الخطافات:

- **تسلسلي بترتيب المصفوفة**: في `plugins: [a, b]` تسبق a الفائقة b؛
- **الرمي يُفشل البناء**: رسالة الخطأ تحمل `name` الإضافة والسبب الأصلي (غياب `name` يعود إلى بديل `plugin-<index>`)؛
- **إعادة تحميل فورية في dev**: تعديل جسم دالة الخطاف يسري عند الحفظ (`buildEnd` لا يعمل إلا في البناء).

## إضافة دنيا في خمس دقائق: كائن مضمّن في الموقع

الإضافة لا يلزم أن تكون حزمة npm — ابدأ بكائن مضمّن في `oaspress.config.ts`. المثال التالي يضيف لعلامة تمييز داخليًا: `==نص==` تُصيَّر `<mark>نص</mark>`. الشيفرة كاملة وجاهزة للنسخ:

```ts
// oaspress.config.ts
import type { DocsConfig, OaspressPlugin } from 'oaspress'

// علامة تمييز داخلي: ==نص== → <mark>نص</mark>
const highlight: OaspressPlugin = {
  name: 'highlight', // لتحديد موقع الأخطاء
  markdownIt(md) {
    // تُسجَّل قبل emphasis: == تدخل التحليل الداخلي قبل * و _
    md.inline.ruler.before('emphasis', 'oas_highlight', (state, silent) => {
      const start = state.pos
      const src = state.src
      if (src.charCodeAt(start) !== 0x3d || src.charCodeAt(start + 1) !== 0x3d) return false
      const end = src.indexOf('==', start + 2)
      if (end === -1 || end === start + 2) return false
      if (!silent) {
        const token = state.push('oas_highlight', '', 0)
        token.content = src.slice(start + 2, end)
      }
      state.pos = end + 2
      return true
    })
    // قاعدة التصيير: تهريب المحتوى عبر escapeHtml قبل تغليفه في <mark>، منعًا للحقن
    md.renderer.rules.oas_highlight = (tokens, idx) =>
      `<mark>${md.utils.escapeHtml(tokens[idx]!.content)}</mark>`
  },
}

export default {
  // ...بقية إعدادات الموقع
  plugins: [highlight],
} satisfies DocsConfig
```

احفظ الملف، شغّل `pnpm dev`، واكتب `==نقطة مهمة==` في صفحة لترى التمييز بـ `<mark>`. ملاحظات السلوك (كلها مُتحقَّق منها عمليًا):

- `==` غير المزدوجة (مثل `نص ==غير مكتمل`) تبقى نصًا عاديًا — تدهور رشيق دون ابتلاع محتوى؛
- `====` (محتوى فارغ) لا تُعامَل كعلامة؛
- المحتوى المُعلَّم يُمرَّر كتلةً واحدة، ولا تُحلَّل صيغ الداخلية الأخرى (`*B*` تبقى حرفية في `==A *B* C==`) — هذا المثال مصغَّر عمدًا؛ للتحليل المتداخل داخل العلامة نفّذها بآلية delimiters في markdown-it؛
- المحتوى يُهرَّب عبر `escapeHtml` قبل وصوله إلى HTML، فتُصيَّر `==<script>…</script>==` نصًا خامدًا لا يُنفَّذ؛
- في dev، تعديل جسم الدالة هذا يعيد التحميل عند الحفظ.

## التغليف كحزمة npm

بعد نجاح النسخة المضمّنة، انشرها كحزمة ليتبنى عليها مواقع أخرى بسطر واحد. اتبع تخطيط الأدلة الخاص بحزم الإضافات الرسمية:

```text
oaspress-plugin-highlight/
├── src/
│   ├── index.ts        # المدخل: دالة مصنع تُرجع OaspressPlugin
│   └── client.ts       # اختياري: سكربت عميل (يُترجم بـ tsc إلى dist/client.js)
├── tsconfig.json
├── package.json
└── README.md
```

### أساسيات package.json

```json
{
  "name": "oaspress-plugin-highlight",
  "version": "0.1.0",
  "type": "module",
  "main": "./dist/index.js",
  "types": "./dist/types/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/types/index.d.ts",
      "default": "./dist/index.js"
    }
  },
  "files": ["dist", "README.md"],
  "scripts": {
    "build": "tsc",
    "typecheck": "tsc --noEmit"
  },
  "peerDependencies": {
    "oaspress": ">=0.1.0"
  },
  "devDependencies": {
    "@types/node": "^26.0.0",
    "markdown-it": "^15.0.0",
    "oaspress": "^0.1.0",
    "typescript": "~7.1.2"
  },
  "engines": { "node": "^22.18.0 || ^24.0.0 || >=26.0.0" },
  "license": "MIT",
  "keywords": ["oaspress", "oaspress-plugin", "highlight"]
}
```

- **اصطلاح بادئة `name` بقيمة `oaspress-plugin-*`**: مع الكلمة المفتاحية `oaspress-plugin`، يبحث البحث في npm عن `oaspress-plugin` فيسرد إضافات المنظومة؛
- **`oaspress` في `peerDependencies`**: الإضافة تعمل داخل oaspress الذي ثبّته الموقع، فيكفي الإعلان عن نطاق توافق؛ وأضف نسخة في `devDependencies` (تحتاجها أثناء التطوير لأنواع `OaspressPlugin`)؛
- **المفاتيح الثلاثة `exports` / `main` / `types` مكتملة**: الاستيراد في جهة الموقع `import { highlight } from 'oaspress-plugin-highlight'` يُحلَّ عبر `exports`؛
- **`files` تنشر `dist` وREADME فقط**: `dist/types` منتج `declarationDir` الخاص بـ tsc، ويُنشر مع `dist`.

### نمط دالة المصنع

يصدّر المدخل **دالة مصنع** (تُرجع كائن العقد) بدل تصدير الكائن مباشرةً — الشكل ذاته في `mermaid()` / `katex()` الرسميتين:

```ts
// src/index.ts
import type { OaspressPlugin } from 'oaspress'

export interface HighlightOptions {
  /** وسم التصيير، الافتراضي mark */
  tag?: string
}

export function highlight(options: HighlightOptions = {}): OaspressPlugin {
  const tag = options.tag ?? 'mark'
  return {
    name: 'highlight',
    markdownIt(md) {
      // القاعدة الداخلية وقاعدة التصيير كما في القسم السابق، مع استبدال وسم التغليف بالمتغير
    },
  }
}

export default highlight
```

لماذا نُرجع الكائن بدل تصديره مباشرةً: ① الخيارات مدعومة — الإضافة ذاتها يمكن وصلها مرات بعدادات مختلفة؛ ② القيمة المُعادة موسومة بالنوع `OaspressPlugin`، فتُفحص تواقيع الخطافات على العقد وقت الترجمة؛ ③ تجربة الوصل في جهة الموقع مطابقة للإضافات الرسمية — دومًا `plugins: [myPlugin()]`.

## أربعة أنماط متقدمة

### ‏clientScripts: التصيير عند الحاجة على العميل

النمط الكامل لعناصر نائبة SSR وقت البناء مع تصيير عند الحاجة على العميل (كيف تعمل إضافة mermaid الرسمية)، في أربع خطوات:

1. يتجاوز `markdownIt` المُصيِّر ليُخرج المحتوى الهدف **عنصرًا نائبًا** (بمصدر مهلَّب ومضمَّن — بيئات بلا JS ترى نصًا مقروءًا: تحسين تدريجي لا فراغ)؛
2. يدمج `clientScripts` **سكربت استكشاف**: يبحث عن العناصر النائبة عند الإقلاع ويخرج بلا أي أثر إن لم يجدها؛
3. التبعية الثقيلة تُقسَّم chunk عبر `import()` ديناميكي، وتُجلب عند أول تصيير فقط؛
4. راقب الصنف `dark` على `<html>` وأعد التصيير عند تبديل السمة.

```ts
// src/client.ts —— يُترجم بـ tsc إلى dist/client.js
const nodes = Array.from(document.querySelectorAll<HTMLElement>('div.heavy'))
if (nodes.length > 0) {
  // استيراد ديناميكي للتبعية الثقيلة: chunk مستقل يُجلب عند أول تنفيذ؛
  // استبدل heavy-engine بتبعية التصيير لديك
  const engine = await import('heavy-engine')

  const renderAll = async (): Promise<void> => {
    for (const node of nodes) {
      const source = node.textContent ?? ''
      const { svg } = await engine.render(source)
      node.innerHTML = svg
      node.dataset.rendered = 'true'
    }
  }
  await renderAll()

  // تتبع السمة الداكنة: حالة سمة oaspress تحملها العنصر html.dark
  const isDark = (): boolean => document.documentElement.classList.contains('dark')
  let lastDark = isDark()
  new MutationObserver(() => {
    const dark = isDark()
    if (dark !== lastDark) {
      lastDark = dark
      void renderAll()
    }
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
}

// التصدير الفارغ يميز هذا الملف كوحدة ES: يتطلبه await العلوي (tsc)؛ بلا أثر على التغليف
export {}
```

التسجيل في المدخل (مسار مطلق مرتكز على ناتج الترجمة، مستقل عن موضع التثبيت):

```ts
import { fileURLToPath } from 'node:url'
import type { OaspressPlugin } from 'oaspress'

const plugin: OaspressPlugin = {
  name: 'heavy',
  clientScripts: [fileURLToPath(new URL('./client.js', import.meta.url))],
}
```

ملاحظات:

- الصفحات بلا عناصر نائبة: السكربت يعمل ويخرج بلا أي أثر DOM / شبكي — هكذا تحقق «صفحات بلا مخططات = صفر طلبات»؛
- فشل التصيير يتدهور إلى الإبقاء على نص المصدر في العنصر النائب مع `console.warn` دون كسر الصفحة؛
- في حزمة العميل تُوضع سكربتات الإضافات قبل مدخل الموقع — قدرات الإضافات جاهزة قبل إقلاع الموقع؛
- **‏تنقّل SPA**: التنقل داخل الموقع يستبدل منطقة المحتوى فقط ولا يعيد تشغيل السكربتات العميلة — بعد كل تبديل محتوى يبعث إطار العمل الحدث `oaspress:navigate` (و`detail.route` هو مسار الصفحة الجديدة؛ تحديثات dev الساخنة تبعه كذلك، أما التحميل الأول عبر SSR فلا). ينبغي للسكربتات العميلة الاستماع إليه لإعادة مسح العناصر النائبة الجديدة وتهيئتها (مع تجاوز المهيأ منها سابقًا)؛ إضافات mermaid وchart الرسمية تفعل ذلك نفسه — فاقتبسها ليكتمل سيناريو SPA.

### ‏pageHead(env): حقن head حسب الحاجة

نمط «الصفحات التي تستخدم القدرة فقط تحمّل نمطها البصري / سكربتها»: قاعدة core في `markdownIt` توسم `state.env`، و`pageHead` يقرر الحقن بحسب الوسم. المثال التالي يحقن ورقة الأنماط فقط في الصفحات الحاوية سياج `heavy`:

```ts
import type { OaspressPlugin } from 'oaspress'

const heavy: OaspressPlugin = {
  name: 'heavy',
  markdownIt(md) {
    // قاعدة core تعمل في نهاية السلسلة: تمسح شجرة التوكن العلوية وتوسم env عند الإصابة
    md.core.ruler.push('oas-heavy-presence', (state) => {
      const hasHeavy = state.tokens.some(
        (t) => t.type === 'fence' && t.info.trim() === 'heavy',
      )
      if (hasHeavy) state.env.oasHeavy = true
    })
  },
  pageHead(env) {
    // الصفحات الموسومة فقط تُرجع وسومًا، والبقية تُرجع null → صفر حقن
    return env.oasHeavy === true
      ? [['link', { rel: 'stylesheet', href: '/heavy/style.css' }]]
      : null
  },
  publicAssets: [{ from: './assets/heavy', to: 'heavy' }],
}
```

ملاحظات:

- `env` تنشئه المنصة لكل صفحة، وتبقى عبر التصيير وما بعده — عبرها ينتقل «هل تحوي هذه الصفحة المحتوى الهدف» بين `markdownIt` و`pageHead`؛
- التوكنات الناتجة في الطور الداخلي تتدلى من `children` لتوكنات الكتلة: عند استكشاف محتوى داخلي (كالصيغ) يجب التعمق في `children` (وهو ما تفعله إضافة katex الرسمية فعلًا)؛
- القيم المُعادة تمر عبر القائمة البيضاء لوسوم head؛ و`null` / `undefined` / غير المصفوفات كلها تعني «لا تحقن في هذه الصفحة».

### ‏publicAssets: توفير الأصول الثابتة

الإعلان `{ from, to }` يعرّف دليل أصول ثابتة:

- **build**: يُنسخ دليل `from` بالكامل إلى المسار الفرعي `to` في جذر الناتج (بعد نسخ `public/`)؛
- **dev**: الوسيط يخدم دليل `from` مباشرةً على المسار `to` ذاته، دون نسخ؛
- **التعارض يفشل بصوت عال**: وجود ملف هدف مسبقًا (تعارض مع ناتج `public/` أو إضافة أخرى) يُفشل البناء دون تجاوز صامت؛
- **كتابة `from`**: الكائنات المضمّنة تكتب مسارًا نسبيًا إلى `oaspress.config.ts` (مثل `./assets/heavy`)؛ وحزم npm ترتكزه على ناتج الترجمة — `fileURLToPath(new URL('./assets/heavy', import.meta.url))` — مستقلةً عن موضع التثبيت.

من أين تأتي أصول الحزمة؟ توزيعات التبعيات كثيرًا ما تحمل أنماطًا / خطوطًا / wasm؛ وtsc لا يترجم إلا TS ولا ينقل شيئًا — استخدم سكربت بناء لانتقائها إلى `dist` الخاصة بك (هذا نمط إضافة katex الرسمية: سكربت البناء ينتقي `katex.min.css` + `fonts/` من توزيعة katex إلى `dist/assets/katex/`):

```js
// scripts/copy-assets.mjs —— "build" في package.json: "tsc && node scripts/copy-assets.mjs"
import { copyFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
// الحل الشرطي يصل إلى مدخل توزيعة التبعية؛ دليله هو دليل التوزيعة
const engineDist = path.dirname(require.resolve('heavy-engine'))

const target = path.join(packageRoot, 'dist', 'assets', 'heavy')
mkdirSync(target, { recursive: true })
copyFileSync(path.join(engineDist, 'heavy.css'), path.join(target, 'heavy.css'))
```

### ‏markdownIt: تمرير الخيارات

خيارات دالة المصنع تُمرَّر إلى إضافة markdown-it التحتية عبر `md.use(plugin, ...args)` — الطريقة القياسية لوصل إضافة markdown-it جاهزة من المنظومة:

```ts
import type { OaspressPlugin } from 'oaspress'
import someMdPlugin from 'some-md-plugin'

export interface MyPluginOptions {
  /** خيارات تُمرَّر إلى إضافة markdown-it التحتية */
  throwOnError?: boolean
}

export function myPlugin(options: MyPluginOptions = {}): OaspressPlugin {
  return {
    name: 'my-plugin',
    markdownIt(md) {
      // كل ما بعد الوسيط الثاني في md.use يذهب كما هو إلى مصنع إضافة markdown-it
      md.use(someMdPlugin, options)
    },
  }
}
```

**ملاحظة فك تغليف تبعيات CJS**: بعض حزم npm هي CJS مترجَمة بـ TS (شكل `exports.default = fn`) — استيراد ESM في Node يستلم كائن exports كاملًا، والدالة الحقيقية على `.default`، واستدعاء `md.use(x)` مباشرةً يفشل برسالة `x.apply is not a function`. الفك الدفاعي (استخدم القيمة كما هي إذا كانت دالة أصلًا):

```ts
const plugin =
  typeof imported === 'function'
    ? imported
    : ((imported as { default?: typeof imported }).default ?? imported)
```

إضافة katex الرسمية تحمل هذه الشيفرة بعينها (فك `@vscode/markdown-it-katex`). وضبط `moduleResolution` إلى `bundler` (انظر القسم التالي) يقلّص هذا الصنف من الفخاخ بوضوح.

## ملاحظات المؤلفين

### TypeScript: يُنصح بـ `moduleResolution: 'bundler'`

توصية `tsconfig.json` لحزم الإضافات:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "strict": true,
    "skipLibCheck": true,
    "declaration": true,
    "declarationDir": "dist/types",
    "outDir": "dist",
    "rootDir": "src"
  },
  "include": ["src"]
}
```

- ناتج الإضافة يصل إلى الموقع في النهاية عبر بناء Vite في oaspress؛ ودلالات الحل في `bundler` مطابقة لسلوك المُغلِّف، وهي الأقرب للواقع؛
- ‏`moduleResolution: 'NodeNext'` يحلّ بدلالات زمن تشغيل Node: حين يقابل تبعية CJS مترجَمة بـ TS (شكل `exports.default = fn`) يتدهور الاستيراد المسماى إلى `default` وقت التشغيل ويحتاج فكًا يدويًا (فخ katex في القسم السابق)؛ وقواعد التفاعل في `bundler` مطابقة لسلوك المُغلِّف الفعلي، فيقلّ هذا الصنف من الفخاخ بوضوح؛
- ‏`module: 'ESNext'` مطلب لازم لـ `bundler` (استراتيجية الحل bundler لا تتوافق إلا مع `ESNext` / `Preserve`).

### اصطلاح تتبع السمة الداكنة

- حالة سمة oaspress يحملها الصنف `dark` على `<html>`: ‏`document.documentElement.classList.contains('dark')`؛
- كل محتوى يعتمد تصييره على السمة (ألوان المخططات، ألوان الصيغ…)، ضع فحص السمة في سكربت العميل: ‏`MutationObserver` على خاصية `class` لـ `<html>`، مع إعادة تصيير عند تبديل السمة (أسلوب إضافة mermaid الرسمية)؛
- HTML الساكن الناتج وقت البناء لا يعرف السمة — لا تكتب ألوانًا مرتبطة بالسمة مرحلة SSR.

### اصطلاح alt لإمكانية الوصول في svg

- مخرجات svg التي تحمل `role="img"` يجب أن يكون لها اسم متاح: عنصر `<title>` ابنًا أو خاصية `aria-label`؛
- الاصطلاح في هذه المنظومة: الإعلان `alt="نص بديل"` في سطر المصدر → يُكتب في العنصر النائب كـ `data-alt` وقت البناء → بعد التصيير على العميل يُحقن `data-alt` في `<title>` الخاص بـ svg؛ وغيابه يعود إلى نص افتراضي «مخطط + نوع المحتوى»؛
- إضافة mermaid الرسمية تنفذ السلسلة كاملة (`alt="مخطط تسجيل الدخول"` في سطر السياج → `data-alt` → `<title>` في svg)، فانسخها كما هي.

### التراخيص: تراخيص التبعيات وNOTICE

افحص تراخيص تبعياتك قبل النشر إلى npm:

- **MIT / Apache-2.0**: تراخيص متساهلة؛ اعتمدها مباشرةً واحفظ إشعارات حقوق النشر والترخيص في توزيعتك (أدرج ملف LICENSE ضمن `files`)؛
- **MPL-2.0**: copyleft على مستوى الملف — تعديل ملفات مصدرها فقط يستلزم نشر النسخ المعدلة منها؛ الاعتماد دون مساس بمصدرها يترك شفرك الخاص بلا مساس؛
- **التبعيات الحاملة لملف NOTICE** (شائعة في مشاريع Apache-2.0): مرّر محتوى NOTICE مع توزيعتك؛
- حزم الإضافات الرسمية تستخدم الترخيص المزدوج `MIT OR Apache-2.0` في حقل `license` (صيغة تعبير SPDX) — مرجع قابل للاستخدام؛ للتوزيع المغلق أو الاستخدام التجاري، أكّد طريقة الالتزام المناسبة لحالتك.

## أين تقرأ مصادر الإضافات الرسمية

حزم الإضافات الرسمية الأربع مرجع كامل للعقد (ضمن `packages/` في المستودع متعدد الحزم؛ انظر [مستودع GitHub](https://github.com/openappsys/oaspress)):

- **`packages/plugin-mermaid`**: ‏`clientScripts` + تجاوز مُصيِّر السياج في `markdownIt` + `client.ts` (تصيير عند الحاجة، تتبع السمة الداكنة، حقن `<title>` في svg، تدهور عند الفشل) — التنفيذ الكامل لنمط التصيير على العميل؛
- **`packages/plugin-katex`**: تسجيل إضافة markdown-it خارجية في `markdownIt` + قاعدة core لوسم env + حقن `pageHead` حسب الحاجة + توفير الأصول عبر `publicAssets` + سكربت بناء `copy-assets` — التنفيذ الكامل لنمط SSR وقت البناء.
- **`packages/plugin-d2`**: سياج في `markdownIt` + تصيير SVG عبر محرك d2 وقت البناء (نسختان فاتحة وداكنة) مع إرفاق إشعار MPL-2.0 مع الحزمة — نمط SSR وقت البناء مع محرك خارجي؛
- **`packages/plugin-chart`**: تجاوز مُصيِّر السياج في `markdownIt` يُخرج عنصر `<oas-chart>` المخصص مباشرةً — نمط موائم نحوي خالص بلا شيفرة عميل (التصيير كله على عاتقة مكتبة المكونات).

للنتيجة موصولةً انظر [المخططات والصيغ الرياضية](/ar/guide/diagrams-math) (الصفحة ذاتها مثال حيّ للإضافات الأربع معًا)؛ والتعريف المرجعي لدلالات العقد في «الإضافات وخطافات دورة الحياة» في [مرجع الإعدادات](/ar/guide/configuration).
