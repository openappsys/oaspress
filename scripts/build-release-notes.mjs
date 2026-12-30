#!/usr/bin/env node
/**
 * 生成双语（中文 / 英文）GitHub Release notes（tag 发布通道专用）：
 * - 区间：当前 tag（`--tag`，缺省取 GITHUB_REF_NAME，再缺省取最新 tag）到上一个 semver tag；
 *   无上一个 tag（首次发布）时从仓库首个提交起算；
 * - 结构：**语言分段**——「简体中文」在上、「English」在下，段顶互链「中文 |
 *   English」并带 `<a name>` 锚点；锚点名带版本号（如 `english-v0.1.1`）保证
 *   /releases 列表页多版本正文同屏时全局唯一、互链不错跳；段内按 conventional
 *   commit 前缀分组（feat / fix / perf / docs / refactor / test / chore|build|ci /
 *   其他），空组不输出；
 * - 条目：`- 主题 [`短SHA`](commit 链接)`，链接由 GITHUB_SERVER_URL / GITHUB_REPOSITORY
 *   拼出（Release workflow 仅在 GitHub 运行；本地预览缺省退化为纯代码片段）；
 *   主题保留原始语言（仓库提交本就中英混写），双语体现在语言段落与分组标题，
 *   条目在两段各出现一次；
 * - 输出：`--out <file>` 写文件（CI 用），缺省打印 stdout。
 */

import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { writeFileSync } from 'node:fs'

const run = promisify(execFile)

/** 解析 CLI 参数：--tag <t> / --prev <t> / --out <file>。 */
function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i]
    if (key === '--tag' || key === '--prev' || key === '--out') {
      const value = argv[i + 1]
      if (value === undefined) throw new Error(`${key} 缺少参数值`)
      out[key.slice(2)] = value
      i += 1
    }
  }
  return out
}

async function git(...args) {
  const { stdout } = await run('git', args, { maxBuffer: 16 * 1024 * 1024 })
  return stdout.trim()
}

/** semver tag 排序（仅接受 v<major>.<minor>.<patch>，预发布 tag 不参与上一版推导）。 */
function compareSemver(a, b) {
  const pa = a.slice(1).split('.').map(Number)
  const pb = b.slice(1).split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pb[i] - pa[i]
  }
  return 0
}

/** conventional commit 前缀 → 中/英双语小节标题（顺序即输出顺序）。 */
const SECTIONS = [
  { types: ['feat'], titleZh: '新特性', titleEn: 'Features' },
  { types: ['fix'], titleZh: '问题修复', titleEn: 'Bug Fixes' },
  { types: ['perf'], titleZh: '性能', titleEn: 'Performance' },
  { types: ['docs'], titleZh: '文档', titleEn: 'Documentation' },
  { types: ['refactor'], titleZh: '重构', titleEn: 'Refactoring' },
  { types: ['test'], titleZh: '测试', titleEn: 'Tests' },
  { types: ['chore', 'build', 'ci', 'style'], titleZh: '工程与构建', titleEn: 'Chores & Build' },
  { types: [], titleZh: '其他变更', titleEn: 'Other changes' },
]

/** 剥掉 conventional 前缀（含 scope 与感叹号），保留主题正文。 */
function stripTypePrefix(subject) {
  return subject.replace(/^(?:[a-z]+)(?:\([^)]*\))?!?:\s*/, '')
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const tag =
    args.tag ??
    process.env.GITHUB_REF_NAME ??
    (await git('describe', '--tags', '--abbrev=0'))
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) {
    throw new Error(`tag「${tag}」不是 v<major>.<minor>.<patch> 形态，无法推导发布区间`)
  }

  const tags = (await git('tag', '--list', 'v*')).split('\n').filter((t) => /^v\d+\.\d+\.\d+$/.test(t))
  tags.sort(compareSemver)
  const index = tags.indexOf(tag)
  if (index === -1) throw new Error(`本地不存在 tag「${tag}」（先 git fetch --tags 或显式传 --tag）`)
  const prev = args.prev ?? tags[index + 1] ?? null

  // 区间下界：有上一版用上一版 tag；首次发布从仓库首个提交起算
  const base = prev ?? (await git('rev-list', '--max-parents=0', 'HEAD')).split('\n').pop()
  const range = `${base}..${tag}`

  const logRaw = await git('log', range, '--no-merges', '--format=%h%x09%s')
  const commits = logRaw
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => {
      const [sha, ...rest] = line.split('\t')
      return { sha, subject: rest.join('\t') }
    })

  const server = process.env.GITHUB_SERVER_URL ?? 'https://github.com'
  const repository = process.env.GITHUB_REPOSITORY ?? ''
  const commitLink = (sha) =>
    repository !== '' ? `[${sha}](${server}/${repository}/commit/${sha})` : `\`${sha}\``

  const lines = [`## ${tag}`, '']
  lines.push('> 📖 文档站 / Docs: https://oaspress.dev · 📦 npm: https://www.npmjs.com/package/oaspress')
  lines.push('')

  // 按类型分组（空组省略）；两个语言段落复用同一份分组与条目
  const grouped = SECTIONS.map((section) => {
    const entries = commits.filter((commit) => {
      if (section.types.length === 0) {
        // 「其他变更」：不匹配任何已知前缀的提交
        return !/^[a-z]+(\([^)]*\))?!?:\s/.test(commit.subject)
      }
      return section.types.some((type) =>
        new RegExp(`^${type}(\\([^)]*\\))?!?:`, 'i').test(commit.subject),
      )
    })
    return { ...section, entries }
  }).filter((group) => group.entries.length > 0)

  const renderEntries = (titleKey) => {
    for (const group of grouped) {
      lines.push(`#### ${group[titleKey]}`)
      for (const entry of group.entries) {
        lines.push(`- ${stripTypePrefix(entry.subject)} (${commitLink(entry.sha)})`)
      }
      lines.push('')
    }
  }

  /* 语言分段：简体中文段在上、English 段在下，段内按 conventional commit 前缀分组。
     互链锚点带版本号（如 english-v0.1.1）——/releases 列表页会渲染每个版本的正文，
     不带版本的锚点名会在多版本下重复（浏览器只认第一个 = 最新版，点旧版互链会错跳）；
     版本号保证全局唯一，列表页 / 单版本页都精确跳到自己版本的段落。
     GitHub 清洗器会给 name 加 user-content- 前缀，正文链接能否命中由前端处理。 */
  lines.push('### 简体中文')
  lines.push(`<a name="简体中文-${tag}"></a>`)
  lines.push(`中文 | [English](#english-${tag})`)
  lines.push('')
  renderEntries('titleZh')

  lines.push('### English')
  lines.push(`<a name="english-${tag}"></a>`)
  lines.push(`[简体中文](#简体中文-${tag}) | English`)
  lines.push('')

  lines.push(
    `**Full Changelog**: ${repository !== '' ? `${server}/${repository}/compare/${base}...${tag}` : `${base}...${tag}`}`,
  )
  lines.push('')

  const markdown = lines.join('\n')
  if (args.out !== undefined) {
    writeFileSync(args.out, markdown, 'utf8')
    process.stdout.write(`release notes 已写入 ${args.out}（区间 ${range}，共 ${commits.length} 条提交）\n`)
  } else {
    process.stdout.write(`${markdown}\n`)
  }
}

await main()
