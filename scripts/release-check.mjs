/**
 * oaspress 发布前硬校验（单文件精简版；判定矩阵同发布门禁通用口径）。
 *
 * fail closed 原则：任何「无法证明绿」的情形（空结果、pending/queued、failure、
 * 非 CI workflow、异 SHA、非法输入）一律不放行——只认账面上的证据，
 * 不做等待与重试，也没有任何跳过通道。
 *
 * 用法：
 * - CI verify-quality：`node scripts/release-check.mjs --verify-ci`
 *   经 gh CLI 查 GitHub API（鉴权自动取 GITHUB_TOKEN / GH_TOKEN 环境变量）：只接受
 *   同仓库、GITHUB_SHA 对应、.github/workflows/ci.yml 的 completed+success run；
 *   其他 SHA / pending / failure / 空结果一律 fail closed
 * - CI publish（严格）/ 本地自检：`node scripts/release-check.mjs <版本，如 0.1.0> --require-tag-head`
 *   ① tag v<版本> 必须已存在且解析（lightweight/annotated 均可）到 HEAD；
 *   ② packages/oaspress/package.json 的 version 必须 == 目标（0.0.0 占位值拒绝发布）；
 *   ③ 若运行环境提供 GITHUB_SHA，HEAD 还必须等于它（checkout 漂移防护）。
 *   任何不一致直接失败，无警告通道
 */
import { readFileSync } from 'node:fs'
import { execFileSync, execSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

/** verify-quality 只认这份 workflow 的 run（其他 workflow 不算「完整 CI」） */
const CI_WORKFLOW_PATH = '.github/workflows/ci.yml'
/** 发布包的 package.json：目标版本必须与它一致 */
const PKG_JSON_PATH = 'packages/oaspress/package.json'

const GIT_OPTS = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }

const short = (sha) => (typeof sha === 'string' ? sha.slice(0, 9) : String(sha))

/** 发布版本解析：接受 'v0.1.0' / '0.1.0'，非 x.y.z（含 prerelease、短版本、任意文本）一律 null */
function parseReleaseVersion(ref) {
  if (typeof ref !== 'string') return null
  const m = ref.match(/^v?(\d+\.\d+\.\d+)$/)
  return m ? m[1] : null
}

/** 形状白名单：既是 fail closed，也保证经 shell 调 gh 时 URL 里不含任何可注入元字符 */
const isSha = (s) => typeof s === 'string' && /^[0-9a-f]{40}$/i.test(s)
const isRepo = (s) => typeof s === 'string' && /^[\w.-]+\/[\w.-]+$/.test(s)

/** HEAD 提交 SHA；无提交/非 git 环境返回 null */
function headSha() {
  try {
    return execSync('git rev-parse HEAD', GIT_OPTS).trim()
  } catch {
    return null
  }
}

/** tag v<版本> 解析到的提交 SHA（lightweight/annotated 均解引用到 commit）；不存在/不可解析返回 null */
function tagCommitSha(version) {
  try {
    return execSync(`git rev-parse "v${version}^{commit}"`, GIT_OPTS).trim()
  } catch {
    return null
  }
}

/**
 * 经 gh CLI 查询该 SHA 的 workflow run 列表。
 * Windows 上 gh 常以 gh.cmd shim 安装，无 shell 的 spawn 只找 gh.exe
 * → 须经 shell 且用整条命令字符串、URL 加引号；其余平台直接 spawn：无 shell、无手写引号。
 * repo/sha 已过形状白名单，两种形态都无注入面。
 */
function fetchRuns(repo, sha) {
  const url = `repos/${repo}/actions/runs?head_sha=${sha}&per_page=100`
  const opts = { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }
  const out =
    process.platform === 'win32'
      ? execFileSync(`gh api "${url}"`, { ...opts, shell: true })
      : execFileSync('gh', ['api', url], opts)
  return JSON.parse(out).workflow_runs
}

/**
 * verify-quality 的唯一放行条件：同仓库、目标 SHA、CI workflow 的 completed+success
 * run 至少一条。返回 `{ ok: true, run }` 或 `{ ok: false, reasons: [...] }`。
 *
 * 逐层过滤并在每层缺口给出可操作原因：空结果 → 非 CI workflow → 其他 SHA →
 * 异仓库 head → 未到 completed+success。任一层为空即 fail closed。
 */
function evaluateCiRuns({ runs, sha, repo }) {
  if (!isSha(sha)) return { ok: false, reasons: [`目标 SHA 非法或缺失：${String(sha)}`] }
  if (!isRepo(repo)) return { ok: false, reasons: [`目标仓库非法或缺失：${String(repo)}`] }
  if (!Array.isArray(runs) || runs.length === 0) {
    return { ok: false, reasons: ['CI run 查询结果为空——该提交没有任何 workflow 运行记录，拒绝放行'] }
  }
  const ciRuns = runs.filter((r) => r && r.path === CI_WORKFLOW_PATH)
  if (ciRuns.length === 0) {
    return {
      ok: false,
      reasons: [
        `没有任何 ${CI_WORKFLOW_PATH} 的 run（仅 ${runs.length} 条其他 workflow 记录）——完整 CI 未在该提交上运行，拒绝放行`,
      ],
    }
  }
  const sameSha = ciRuns.filter((r) => r.head_sha === sha)
  if (sameSha.length === 0) {
    const shas = [...new Set(ciRuns.map((r) => String(r.head_sha).slice(0, 8)))].join(', ')
    return { ok: false, reasons: [`CI run 存在但 head_sha 均非目标 SHA（${shas} ≠ ${sha.slice(0, 8)}）——拒绝放行`] }
  }
  const sameRepo = sameSha.filter((r) => r.head_repository && r.head_repository.full_name === repo)
  if (sameRepo.length === 0) {
    return { ok: false, reasons: [`同 SHA 的 CI run 不属于本仓库（${repo}）——拒绝放行`] }
  }
  const green = sameRepo.find((r) => r.status === 'completed' && r.conclusion === 'success')
  if (green) return { ok: true, run: green }
  const detail = sameRepo
    .map((r) => `status=${r.status}${r.conclusion ? ` conclusion=${r.conclusion}` : ''}`)
    .join('；')
  return { ok: false, reasons: [`CI run 未到达 completed+success（${detail}）——pending/queued/failure 一律不放行`] }
}

/** --verify-ci：查询 GitHub API，同 SHA 完整 CI 绿才放行（只在 GitHub Actions 内可用） */
function verifyCi() {
  const repo = process.env.GITHUB_REPOSITORY
  const sha = process.env.GITHUB_SHA
  if (!repo || !sha) {
    console.error('✗ [verify-ci] 缺 GITHUB_REPOSITORY / GITHUB_SHA——该模式只能在 GitHub Actions 内运行')
    process.exit(1)
  }
  if (!isSha(sha) || !isRepo(repo)) {
    console.error(`✗ [verify-ci] GITHUB_REPOSITORY / GITHUB_SHA 形状非法（repo=${repo}）——fail closed`)
    process.exit(1)
  }
  let runs
  try {
    runs = fetchRuns(repo, sha)
  } catch (err) {
    const detail = String((err && err.stderr) || err.message || err)
      .split(/\r?\n/)[0]
      .slice(0, 300)
    console.error(`✗ [verify-ci] 无法查询 CI run（gh api 失败）：${detail}\n  fail closed：查不到证据不放行`)
    process.exit(1)
  }
  const result = evaluateCiRuns({ runs, sha, repo })
  if (!result.ok) {
    for (const r of result.reasons) console.error(`✗ [verify-ci] ${r}`)
    console.error('[verify-ci] 同 SHA 完整 CI 绿色结论不存在，禁止发布（需先让该提交完整跑绿 CI）')
    process.exit(1)
  }
  console.log(
    `[verify-ci] ✓ ${repo}@${short(sha)} 的完整 CI 已跑绿：${result.run.html_url}` +
      `（${result.run.name} #${result.run.run_number}），放行`,
  )
}

/** --require-tag-head：版本一致性 + tag 必须解析到已验证的 HEAD（严格模式，无警告通道） */
function checkTagHead(version) {
  // 0.0.0 是占位约定（新包 stage 锁名时的 registry 占位版本），禁止作为正式发布版本
  if (version === '0.0.0') {
    console.error('✗ 0.0.0 是占位版本，禁止通过 tag 发布')
    process.exit(1)
  }

  let pkgVersion
  try {
    pkgVersion = JSON.parse(readFileSync(PKG_JSON_PATH, 'utf8')).version
  } catch {
    console.error(`✗ 无法读取 ${PKG_JSON_PATH}——fail closed`)
    process.exit(1)
  }
  if (pkgVersion !== version) {
    console.error(`✗ ${PKG_JSON_PATH} 的 version（${String(pkgVersion)}）≠ 目标 ${version}——tag 与包版本必须一致`)
    process.exit(1)
  }

  const head = headSha()
  if (!head) {
    console.error('✗ [strict] 无法解析 HEAD（非 git 仓库或无提交）——拒绝放行')
    process.exit(1)
  }
  const envSha = process.env.GITHUB_SHA
  if (envSha && envSha !== head) {
    console.error(
      `✗ [strict] HEAD ${short(head)} ≠ GITHUB_SHA ${short(envSha)}——checkout 未固定在验证通过的提交，禁止发布`,
    )
    process.exit(1)
  }
  const tagSha = tagCommitSha(version)
  if (!tagSha) {
    console.error(`✗ [strict] tag v${version} 不存在——发布由 tag 触发，tag 必须已存在且指向验证通过的提交`)
    process.exit(1)
  }
  if (tagSha !== head) {
    console.error(
      `✗ [strict] tag v${version} 解析到 ${short(tagSha)}，≠ HEAD ${short(head)}` +
        `——tag 在验证后被移动（或未指向验证提交），禁止发布`,
    )
    process.exit(1)
  }
  console.log(`[release-check] 通过：oaspress 版本 ${version} 与 tag v${version} 一致，tag 指向验证 SHA ${short(head)}`)
}

function printUsage() {
  console.log(`用法：
  node scripts/release-check.mjs --verify-ci
      CI verify-quality：校验 GITHUB_SHA 在同仓库 ${CI_WORKFLOW_PATH} 有 completed+success 记录（fail closed）
  node scripts/release-check.mjs <版本，如 0.1.0> --require-tag-head
      CI publish（严格）/ 本地自检：校验 ${PKG_JSON_PATH} version == 目标，
      且 tag v<目标> 解析到 HEAD（有 GITHUB_SHA 时还须等于它）`)
}

function main() {
  const args = process.argv.slice(2)
  if (args[0] === '--help' || args[0] === '-h') {
    printUsage()
    return
  }
  if (args[0] === '--verify-ci') return verifyCi()

  const requireTagHead = args.includes('--require-tag-head')
  const version = parseReleaseVersion(args[0])
  if (!version) {
    if (args[0] !== undefined) {
      console.error(
        `✗ 「${args[0]}」不是合法的 x.y.z 目标版本——非 semver tag 直接失败（不支持 prerelease / 短版本 / 其他写法）`,
      )
    } else {
      console.error('✗ 缺少参数。')
    }
    printUsage()
    process.exit(1)
  }
  if (!requireTagHead) {
    console.error('✗ 本脚本仅支持严格模式：请追加 --require-tag-head（tag 必须解析到 HEAD，无警告通道）')
    process.exit(1)
  }
  checkTagHead(version)
}

// 供本地 fixture 测试导入判定矩阵（导入时不触发任何副作用）；
// 仅作为主模块直跑时才执行 main()
export { parseReleaseVersion, evaluateCiRuns }

const invokedDirectly =
  !!process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href

if (invokedDirectly) {
  try {
    main()
  } catch (err) {
    console.error(`✗ [release-check] 未捕获异常：${String((err && err.message) || err)}`)
    process.exit(1)
  }
}

