#!/usr/bin/env node
/**
 * 多包幂等发布助手（release.yml publish 步专用，本地可手动演练，绝不隐式发布）：
 * - 清单与顺序：`PUBLISH_PACKAGES` 按依赖拓扑排列——主包 oaspress 在前、官方插件包在后
 *   （插件 peerDependencies 声明 `oaspress >=0.1.2`，主包必须先存在于 registry）；
 * - 幂等：逐包先查 npm 官方源同版本是否已存在，已存在则跳过（发布中途失败如
 *   provenance 校验后重跑不会 403），缺失才在该包目录执行 `npm publish --access public`；
 *   存在性检查固定打官方源 https://registry.npmjs.org——安装源可能被本地/runner 配置为
 *   加速镜像，镜像元数据滞后会漏判已发布版本 → 二次发布 403；
 *   （plugin-d2 / plugin-chart 的 0.1.2 由维护者本地手工首发，tag 通道跑到时自动跳过）；
 * - OIDC Trusted Publishing：本脚本不读取、不注入任何 token（不设置 NODE_AUTH_TOKEN），
 *   npm CLI 在 GitHub Actions 内自动以 OIDC 身份换取短效发布凭证
 *   （release.yml 的 publish job 已声明 `id-token: write`）；
 * - fail fast：任一包处理失败立即报错（标明具体包名）并退出非零，不继续后续包；
 * - 守卫：`private: true` 包拒绝进入发布通道（fail closed）；`version` 缺失或
 *   `0.0.0` 占位值拒绝发布（与 scripts/release-check.mjs 的占位值口径一致）；
 * - 演练：`--pack-dry-run` 对清单内各包目录跑 `npm pack --dry-run`
 *   （校验 files / tarball 内容，零 registry 写入，本地可用）；
 * - 暂存：`--stage` 改跑 `npm stage publish`（推入 Staged Packages 待 npmjs.com
 *   2FA 批准后才公开）——与发布同一清单/同一幂等跳过逻辑；stage 同样拒绝重复
 *   推送已公开版本（npm 报 cannot publish over），故已存在的包一律跳过。
 *
 * 用法：
 *   node scripts/publish-packages.mjs                 # 幂等发布清单内全部包
 *   node scripts/publish-packages.mjs --stage         # 逐包 npm stage publish（暂存待 2FA 批准）
 *   node scripts/publish-packages.mjs --pack-dry-run  # 仅逐包打包演练（不触网发布）
 */

import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT_PATH = fileURLToPath(import.meta.url)
const REPO_ROOT = resolve(dirname(SCRIPT_PATH), '..')

/**
 * 发布清单（单一事实源；目录名相对 packages/）。顺序即发布顺序（依赖拓扑）：
 * oaspress（主包）必须先发布——各官方插件包的 peerDependencies
 * 声明 `oaspress >=0.1.2`，主包缺位时插件包的发布与安装校验都无法通过。
 */
export const PUBLISH_PACKAGES = ['oaspress', 'plugin-mermaid', 'plugin-katex', 'plugin-d2', 'plugin-chart']

/** 存在性检查的判定源：发布目标官方源（理由见文件头注释）。 */
const NPM_REGISTRY = 'https://registry.npmjs.org'

function packageDir(dirName) {
  return join(REPO_ROOT, 'packages', dirName)
}

/** 读包元数据（name / version / private）。 */
function readPackageMeta(dirName) {
  return JSON.parse(readFileSync(join(packageDir(dirName), 'package.json'), 'utf8'))
}

/**
 * 版本存在性检查：`npm view <name>@<version>` 命中即已发布。
 * 任何失败（未发布 / 网络异常）一律按「未发布」处理 → 继续尝试发布（保持发布通道口径）。
 */
function isPublished(name, version) {
  try {
    execSync(`npm view ${name}@${version} version --registry ${NPM_REGISTRY}`, { stdio: 'pipe' })
    return true
  } catch {
    return false
  }
}

/**
 * 幂等发布（或打包演练）核心流程。依赖可注入供纯逻辑自检（不触网、不真发布）：
 * - `readPackage(dirName)` → { name, version, private? }
 * - `isPublished(name, version)` → boolean
 * - `run(command, cwd)` → 在包目录执行 npm 命令
 * - `log(msg)` → 输出行
 */
export function publishPackages({
  packages = PUBLISH_PACKAGES,
  packDryRun = false,
  stage = false,
  readPackage = readPackageMeta,
  isPublished: checkPublished = isPublished,
  run = (command, cwd) => execSync(command, { cwd, stdio: 'inherit' }),
  log = (msg) => console.log(msg),
} = {}) {
  const summary = { packed: [], published: [], staged: [], skipped: [] }

  for (const dirName of packages) {
    const { name, version, private: isPrivate } = readPackage(dirName)

    // 守卫 1：private 包绝不进入发布通道（fail closed）
    if (isPrivate === true) {
      throw new Error(`拒绝发布 private 包（packages/${dirName}）：private 包永不进入发布通道`)
    }
    // 守卫 2：name / version 必须合法且非占位值（0.0.0 是本仓的未定版占位口径）
    if (!name || typeof name !== 'string') {
      throw new Error(`packages/${dirName} 的 package.json 缺少合法 name 字段`)
    }
    if (!version || typeof version !== 'string' || version === '0.0.0') {
      throw new Error(`packages/${dirName}（${name}）的 version 非法或为占位值：${version}`)
    }

    const label = `${name}@${version}`
    try {
      if (packDryRun) {
        log(`🧪 打包演练（零 registry 写入）: ${label}（packages/${dirName}）`)
        run('npm pack --dry-run', packageDir(dirName))
        summary.packed.push(label)
        continue
      }
      if (checkPublished(name, version)) {
        log(`✓ ${label} 已存在于 npm registry——跳过（幂等重跑防护，重复 stage 亦会被 npm 拒绝）`)
        summary.skipped.push(label)
        continue
      }
      if (stage) {
        log(`📦 暂存: ${label}（packages/${dirName}）→ 待 npmjs.com 2FA 批准`)
        run('npm stage publish', packageDir(dirName))
        summary.staged.push(label)
        continue
      }
      log(`📦 发布: ${label}（packages/${dirName}）`)
      run('npm publish --access public', packageDir(dirName))
      summary.published.push(label)
    } catch (err) {
      // fail fast：标明失败的具体包名后立即中断（不继续后续包），由调用方非零退出
      const reason = err instanceof Error ? err.message : String(err)
      throw new Error(`处理 ${label}（packages/${dirName}）失败：${reason}`)
    }
  }

  if (packDryRun) {
    log(`打包演练完成：${summary.packed.length} 包（${summary.packed.join('、')}）`)
  } else if (stage) {
    log(`暂存流程完成：暂存 ${summary.staged.length} / 跳过 ${summary.skipped.length}（${[...summary.staged, ...summary.skipped].join('、')}）`)
  } else {
    const published = summary.published.length ? `（${summary.published.join('、')}）` : ''
    log(`发布流程完成：发布 ${summary.published.length} / 跳过 ${summary.skipped.length}${published}`)
  }
  return summary
}

/** 解析 CLI 参数：仅接受 --pack-dry-run / --stage / --help。未知参数直接报错（不静默忽略）。 */
function parseArgs(argv) {
  const flags = new Set(argv)
  if (flags.has('--help') || flags.has('-h')) return { help: true }
  const unknown = [...flags].filter((flag) => flag !== '--pack-dry-run' && flag !== '--stage')
  if (unknown.length > 0) {
    throw new Error(`未知参数：${unknown.join(' ')}（仅支持 --pack-dry-run / --stage / --help）`)
  }
  return { packDryRun: flags.has('--pack-dry-run'), stage: flags.has('--stage') }
}

// 纯逻辑自检可 import 本模块（无副作用）；仅直接执行时才触达 npm / 文件系统
if (process.argv[1] && resolve(process.argv[1]) === SCRIPT_PATH) {
  try {
    const { packDryRun, stage, help } = parseArgs(process.argv.slice(2))
    if (help) {
      console.log(
        [
          '用法：node scripts/publish-packages.mjs [--pack-dry-run | --stage]',
          '  （缺省）            幂等发布清单内全部包（主包在前，已存在同版本则跳过）',
          '  --stage             逐包 npm stage publish 推入暂存区（待 npmjs.com 2FA 批准）',
          '  --pack-dry-run      仅逐包 npm pack --dry-run 演练，不触网发布',
        ].join('\n'),
      )
    } else {
      publishPackages({ packDryRun, stage })
    }
  } catch (err) {
    console.error(`✗ [publish-packages] ${err instanceof Error ? err.message : String(err)}`)
    process.exit(1)
  }
}
