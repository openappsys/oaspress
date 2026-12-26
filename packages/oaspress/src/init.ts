/**
 * `oaspress init`：在目标目录生成文档站骨架（非交互、可编程调用）。
 *
 * - 生成的站点**零客户端文件**（无 `assets/client.ts` / `assets/site.css`）：
 *   客户端运行时与基线样式由 `oaspress` 包内默认入口提供；需要自定义外观时
 *   放 `assets/site.css` 纯覆写即可（见生成的 README）。
 * - 版本单一事实源：`oaspress` 取框架包自身 version（`^` 前缀），
 *   `@oas-ui/ui` / `icons` / `theme` / `i18n` 与 `typescript` 逐键读取框架包
 *   `peerDependencies`（禁止在脚手架里硬编码版本号，peer 收紧时自动跟随）。
 * - 原子性：先一次性检查全部待生成路径（任一已存在且未 `--force` → 报错列出
 *   全部冲突并终止，不落盘任何文件），再统一创建目录与写入。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

export interface InitProjectOptions {
  /** 目标目录（相对路径按调用方 cwd 解析；本函数内再 path.resolve）。 */
  targetDir: string
  /** 站点标题；缺省取目标目录 basename，basename 为空时用「我的文档站」。 */
  title?: string
  /** 允许覆盖已存在的同名目标文件。 */
  force?: boolean
}

export interface InitProjectResult {
  /** 相对目标目录的生成文件路径（POSIX 分隔，按写入顺序）。 */
  createdFiles: string[]
}

/** 生成的固定文件清单（相对目标目录，POSIX 分隔）。 */
const SCAFFOLD_FILES = [
  'package.json',
  'tsconfig.json',
  'oaspress.config.ts',
  'index.md',
  'guide/getting-started.md',
  '.gitignore',
  'README.md',
] as const

/** 框架包根目录（编译后本模块位于 dist/init.js，`..` 即包根）。 */
const PACKAGE_ROOT = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)))

interface FrameworkPackageInfo {
  version: string
  peerDependencies: Record<string, string>
}

/** 读取框架包 package.json 的 version 与 peerDependencies（单一版本事实源）。 */
function readFrameworkPackage(): FrameworkPackageInfo {
  const raw = JSON.parse(readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8')) as {
    version?: string
    peerDependencies?: Record<string, string>
  }
  const version = typeof raw.version === 'string' && raw.version !== '' ? raw.version : '0.0.0'
  const peerDependencies = raw.peerDependencies ?? {}
  // 脚手架依赖这五个 peer 键派生生成内容；缺键时直接报错（fail loud，不猜版本）
  for (const key of ['@oas-ui/ui', '@oas-ui/icons', '@oas-ui/theme', '@oas-ui/i18n', 'typescript']) {
    if (typeof peerDependencies[key] !== 'string' || peerDependencies[key] === '') {
      throw new Error(`框架包 package.json 缺少 peerDependencies["${key}"]，无法派生脚手架依赖版本`)
    }
  }
  return { version, peerDependencies }
}

/** 目录 basename → 合法 npm 包名：小写、空白/下划线转 -、去非法字符、折叠与修剪 -。 */
export function packageNameFromDir(input: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
  return cleaned === '' ? 'my-docs' : cleaned
}

/** 站点标题缺省值：目标目录 basename（空或仅空白 → 「我的文档站」）。 */
function defaultTitle(targetDir: string): string {
  const base = path.basename(path.resolve(targetDir)).trim()
  return base === '' || base === '.' ? '我的文档站' : base
}

export function initProject(options: InitProjectOptions): InitProjectResult {
  const targetDir = path.resolve(options.targetDir)
  const force = options.force === true
  const title = options.title?.trim() || defaultTitle(targetDir)

  // ── 1. 先一次性检查全部待生成路径（任一冲突且未 --force → 列出并终止，零落盘）──
  const conflicts = SCAFFOLD_FILES.filter((rel) => existsSync(path.join(targetDir, ...rel.split('/'))))
  if (conflicts.length > 0 && !force) {
    const list = conflicts.map((rel) => `  - ${path.join(targetDir, rel)}`).join('\n')
    throw new Error(
      `目标目录已存在同名文件，未生成任何文件（先检查后写入，无半成品残留）：\n${list}\n` +
        '如需覆盖请加 --force 重新运行',
    )
  }

  // ── 2. 统一创建目录与写入 ──
  mkdirSync(targetDir, { recursive: true })
  mkdirSync(path.join(targetDir, 'guide'), { recursive: true })

  const pkg = readFrameworkPackage()
  const titleLiteral = JSON.stringify(title)
  const pkgNameLiteral = JSON.stringify(packageNameFromDir(path.basename(targetDir)))

  const packageJson = {
    name: packageNameFromDir(path.basename(targetDir)),
    version: '0.1.0',
    private: true,
    type: 'module',
    scripts: {
      dev: 'oaspress dev',
      build: 'oaspress build',
      preview: 'oaspress preview',
    },
    dependencies: {
      'oaspress': `^${pkg.version}`,
      '@oas-ui/i18n': pkg.peerDependencies['@oas-ui/i18n'],
      '@oas-ui/icons': pkg.peerDependencies['@oas-ui/icons'],
      '@oas-ui/theme': pkg.peerDependencies['@oas-ui/theme'],
      '@oas-ui/ui': pkg.peerDependencies['@oas-ui/ui'],
    },
    devDependencies: {
      typescript: pkg.peerDependencies.typescript,
    },
  }

  const tsconfigJson = {
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'Bundler',
      strict: true,
      skipLibCheck: true,
      noEmit: true,
    },
    include: ['**/*.ts'],
    exclude: ['node_modules', 'dist'],
  }

  const docsConfigTs = `import type { DocsConfig } from 'oaspress'

export default {
  title: ${titleLiteral},
  description: ${JSON.stringify(`${title} · 基于 oaspress 的文档站`)},
  // 站内链接只指向真实存在的页面路由（与随骨架生成的 markdown 文件一致）
  nav: [
    { text: '首页', link: '/' },
    { text: '快速开始', link: '/guide/getting-started' },
  ],
  sidebar: [
    {
      text: '指南',
      items: [
        { text: '介绍', link: '/' },
        { text: '快速开始', link: '/guide/getting-started' },
      ],
    },
  ],
} satisfies DocsConfig
`

  const indexMd = `---
title: 介绍
description: ${JSON.stringify(`${title} 欢迎页`)}
---

# 欢迎

这是 ${titleLiteral.slice(1, -1)} 的首页。左侧导航与顶栏由 \`oaspress.config.ts\` 驱动，
正文就是本文件——直接改它，浏览器会热更新。

## 三步启动

\`\`\`bash
pnpm install
pnpm dev
\`\`\`

打开 <http://localhost:4180> 即可看到本页；修改 \`oaspress.config.ts\` 或任何
markdown 文件都会自动生效（配置变更自动重建 dev server，内容变更原地热更新）。

::: tip 提示容器
正文可以直接使用 \`:::\` 提示容器（tip / info / success / warning / danger 等），
渲染为站内样式化的提示块——就像当前这段。
:::

## 下一步

- 去看 [快速开始](/guide/getting-started) 了解页面编写方式；
- 在 \`oaspress.config.ts\` 里调整 \`sidebar\` / \`nav\`；
- 需要覆盖默认外观时，在 \`assets/site.css\` 写纯 CSS 覆写即可（无需复制框架文件）。
`

  const gettingStartedMd = `---
title: 快速开始
description: 页面编写与常用配置
---

# 快速开始

## 新建页面

在内容目录（默认项目根）新建 markdown 文件即成为一个页面：
\`guide/usage.md\` → 路由 \`/guide/usage\`；目录下的 \`index.md\` 即目录页。

记得把新页面加进 \`oaspress.config.ts\` 的 \`sidebar\`（链接写站内绝对路由），
侧栏与上下页会随之生成。

## 常用写法

- 标题自动生成锚点并进入右侧目录；
- 围栏代码块带构建期高亮，语言名后可加行高亮与行号标注（如 ts 代码块加行号）；
- 正文可直接写 oas-ui 组件标签（如 oas-button），运行时按需加载升级。

::: warning 标题层级
页面内从 \`##\` 开始组织正文层级（\`#\` 已被页面标题占用），目录只收录 h2 / h3。
:::

## 构建与预览

\`\`\`bash
pnpm build      # 输出到 dist/
pnpm preview    # 本地预览构建产物（默认端口 4181）
\`\`\`
`

  const gitignore = `node_modules/
dist/
*.log
`

  const readmeMd = `# ${title}

基于 [oaspress](https://github.com/openappsys/oaspress) 生成的文档站骨架。

\`\`\`bash
pnpm install    # 安装依赖
pnpm dev        # 开发服务器（默认端口 4180）
pnpm build      # 构建静态站点到 dist/
\`\`\`

## 自定义样式

骨架不含客户端文件：站点外观默认由 \`oaspress\` 包内基线样式提供。
需要覆写时新建 \`assets/site.css\` 写纯 CSS（排在基线之后加载，可覆盖选择器或
替换主题 CSS 变量），无需复制任何框架文件。
`

  const contents: Record<(typeof SCAFFOLD_FILES)[number], string> = {
    'package.json': `${JSON.stringify(packageJson, null, 2)}\n`,
    'tsconfig.json': `${JSON.stringify(tsconfigJson, null, 2)}\n`,
    'oaspress.config.ts': docsConfigTs,
    'index.md': indexMd,
    'guide/getting-started.md': gettingStartedMd,
    '.gitignore': gitignore,
    'README.md': readmeMd,
  }

  const createdFiles: string[] = []
  for (const rel of SCAFFOLD_FILES) {
    const file = path.join(targetDir, ...rel.split('/'))
    writeFileSync(file, contents[rel], 'utf8')
    createdFiles.push(rel)
  }
  return { createdFiles }
}
