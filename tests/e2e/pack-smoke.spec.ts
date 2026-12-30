import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { expect, test } from '@playwright/test'
import { check } from './helpers'

/**
 * pack 后外部干净目录安装冒烟（tests/pack-smoke.test.mjs 迁入标准 runner；
 * 证明脱离 monorepo 与 link: 的发布形态可用）：
 *  1. 对 oaspress 执行 pnpm pack（--ignore-scripts）；5 个 @oas-ui/* 依赖
 *     （core / i18n / icons / theme / ui）按 oaspress devDependencies 钉住的版本
 *     从 npm registry 拉已发布 tarball（npm pack <name>@<ver>，仅下载不执行脚本，
 *     产物 tgz 全部落到临时 tgz/ 目录）；
 *  2. 校验 tgz 内 package.json：docs 无 link:/workspace: 泄漏；5 个 ui 包无
 *     workspace: 协议残留（发现泄漏则改写临时副本重打，绝不流入 install）；
 *  3. 用框架 CLI 的 init 在完全独立目录生成骨架（零客户端文件），把全部依赖改为
 *     本地 tgz 的 file: 引用并在独立 pnpm-workspace.yaml（隔离 workspace 根）中写
 *     overrides 锁定传递依赖后执行 pnpm install；
 *  4. 硬断言真实独立安装：oaspress / ui 的 realpath 落在临时站点自身 node_modules
 *     store 的真实解包目录（非跨仓 link），包内 dist/styles.css 与 dist/client/entry.js
 *     确实落盘；
 *  5. 用安装树里的 CLI 跑 build / preview / dev：浏览器验证样式、侧栏、
 *     SPA 换页与内容热更新（browser fixture，原 chromium.launch 平移）；
 *  6. init 边界：非空目录不带 --force 整体失败且零落盘、--force 覆盖、--help 含 init。
 * finally 杀掉全部自起进程树并删除临时目录。
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const CLI = path.join(ROOT, 'packages', 'oaspress', 'dist', 'cli.js')
const TMP = path.join(ROOT, `.tmp-pack-smoke-${process.pid}`)
const TGZ_DIR = path.join(TMP, 'tgz')
const SITE = path.join(TMP, 'site')

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const children: Array<any> = []

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as net.AddressInfo
      srv.close(() => resolve(port))
    })
  })
}

function runShell(command: string, options: { timeoutMs?: number; cwd?: string } = {}) {
  const r = spawnSync(command, { encoding: 'utf8', shell: true, timeout: options.timeoutMs ?? 180_000, cwd: options.cwd, stdio: ['ignore', 'pipe', 'pipe'] })
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' }
}

/**
 * corepack pnpm 版本 pin 类环境错误识别（范围刻意收窄到两类）：机器运行期 nvm/Node
 * 翻转、corepack shim 失效等会让项目声明的 pnpm 版本（packageManager / devEngines）
 * 与运行期 pnpm 不匹配，pnpm pack / install 以 ERR_PNPM_BAD_PM_VERSION（或 corepack
 * 的「configured to use」拒绝提示）秒败——这是环境问题而非被测代码缺陷。
 * 注意 ERR_PNPM_UNSUPPORTED_ENGINE 与「Invalid package manager specification」
 * 不纳入：它们可能是被打包产物自身 package.json（engines / packageManager 写错）
 * 的真实回归，跳过等于假绿，必须让用例真实失败暴露。
 */
function isPackageManagerEnvError(text: string): boolean {
  return (
    /ERR_PNPM_BAD_PM_VERSION/.test(text) ||
    /This project is configured to use \S+ of pnpm/.test(text)
  )
}

/** 环境错误 → 显式跳过套件（打印警告 + skip 注明原因，不静默绿）。 */
function skipOnPackageManagerEnvError(output: string, where: string): void {
  if (!isPackageManagerEnvError(output)) return
  const reason = `环境自检（${where}）：运行期 pnpm 与项目声明的 packageManager/devEngines 版本不匹配（nvm/Node 翻转或 corepack shim 失效），pnpm pack/install 会秒败——本套件显式跳过。输出：${output.replace(/\s+/g, ' ').slice(0, 240)}`
  console.warn(`  [pack-smoke] SKIP：${reason}`)
  test.skip(true, reason)
}

function spawnNode(args: string[], cwd: string, label: string) {
  const child = spawn(process.execPath, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  child.stdout?.on('data', (c) => { output += c })
  child.stderr?.on('data', (c) => { output += c })
  children.push({ child, label })
  return { child, getOut: () => output }
}

async function stopAllChildren(): Promise<void> {
  for (const { child } of children) {
    if (child.exitCode !== null) continue
    const exited = new Promise<void>((r) => child.once('exit', r))
    child.kill()
    await Promise.race([exited, sleep(4000)])
    if (child.exitCode === null) {
      if (process.platform === 'win32') {
        try { spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', shell: false }) } catch { /* 尽力强杀 */ }
      } else {
        try { child.kill('SIGKILL') } catch { /* 尽力强杀 */ }
      }
    }
  }
  children.length = 0
}

async function waitForHttp(url: string, timeoutMs = 45_000): Promise<Response | null> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(3000), cache: 'no-store' })
      if (r.ok) return r
    } catch { /* 尚未就绪 */ }
    await sleep(300)
  }
  return null
}

/** 读取 tgz 内的 package/package.json（tar 直接输出 stdout，不落盘解压）。
 * tar 用 argv 数组直跑（Windows 10+ / GitHub runner 自带 bsdtar、Ubuntu 自带 GNU tar，
 * 参数通用；不经 shell 避免路径引号与平台差异）。 */
function readTgzPackageJson(tgzPath: string) {
  const r = spawnSync('tar', ['-xOf', tgzPath, 'package/package.json'], { encoding: 'utf8', shell: false, timeout: 30_000 })
  if (r.status !== 0) throw new Error(`读取 ${path.basename(tgzPath)} 内 package.json 失败：${(r.stderr ?? '').slice(0, 200)}`)
  return JSON.parse(r.stdout)
}

function packOne(pkgDir: string, packDestination: string, label: string): string[] {
  const r = runShell('pnpm pack --ignore-scripts --pack-destination ' + JSON.stringify(packDestination), { cwd: pkgDir, timeoutMs: 120_000 })
  if (r.status !== 0) {
    skipOnPackageManagerEnvError(`${r.stderr}\n${r.stdout}`, `pnpm pack ${label}`)
    throw new Error(`pnpm pack（${label}）失败：${(r.stderr || r.stdout).slice(0, 400)}`)
  }
  const tgz = fs.readdirSync(packDestination).filter((f) => f.endsWith('.tgz'))
  return tgz
}

/**
 * oaspress devDependencies 钉住的 @oas-ui/* 版本（单一事实来源，勿硬编码）。
 * core 不在 devDependencies（作为 ui 的依赖间接引入），回退沿用 ui 的钉住版本
 * （五个包同一版本线发布）。读不到具体版本号直接抛错，不做猜测。
 */
function pinnedUiVersion(pkg: string): string {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'packages', 'oaspress', 'package.json'), 'utf8'))
  const dev = (manifest.devDependencies ?? {}) as Record<string, unknown>
  const spec = dev[`@oas-ui/${pkg}`] ?? dev['@oas-ui/ui']
  if (typeof spec !== 'string' || !/^\d+\.\d+\.\d+$/.test(spec)) {
    throw new Error(`无法从 oaspress package.json devDependencies 解析 @oas-ui/${pkg} 的钉住版本（读到：${JSON.stringify(spec)}）`)
  }
  return spec
}

/**
 * 从 npm registry 下载已发布的 @oas-ui/* tarball（npm pack 支持远程 spec；
 * 远程包仅下载解包、不执行任何 prepare 脚本），tgz 落 packDestination，
 * 文件名 oas-ui-<name>-<ver>.tgz（scope @oas-ui 展平为前缀 oas-ui-，
 * 与下方 byName 前缀查找天然兼容）。失败信息带完整命令与输出便于排查。
 */
function fetchRegistryTgz(pkg: string, version: string, packDestination: string): void {
  const spec = `@oas-ui/${pkg}@${version}`
  const cmd = `npm pack ${JSON.stringify(spec)} --pack-destination ${JSON.stringify(packDestination)}`
  const r = runShell(cmd, { cwd: packDestination, timeoutMs: 120_000 })
  if (r.status !== 0) {
    throw new Error(`npm pack ${spec} 失败（exit ${r.status}）\n命令：${cmd}\n输出：${(r.stderr || r.stdout).slice(0, 400)}`)
  }
}

test.describe('pack 后外部干净目录安装冒烟', () => {
  test('6 包 pack → tgz 校验 → init 骨架 → 独立安装 → build/preview/dev → init 边界', async ({ browser }) => {
    test.setTimeout(300_000)
    let cleaned = false
    try {
      // ── 0. 前置自检：框架产物齐全 ──
      for (const rel of ['dist/cli.js', 'dist/init.js', 'dist/styles.css']) {
        if (!fs.existsSync(path.join(ROOT, 'packages', 'oaspress', rel))) {
          throw new Error(`缺少 ${rel}——先运行 pnpm --filter oaspress build`)
        }
      }

      // ── 0.5 环境自检：pnpm exec 会触发 packageManager/devEngines 版本 pin 检查
      // （pnpm --version 不触发），检测到 pin 不匹配即显式跳过（不静默绿）──
      const pmProbe = runShell('pnpm exec node -p "process.version"', { cwd: ROOT, timeoutMs: 60_000 })
      skipOnPackageManagerEnvError(`${pmProbe.stderr}\n${pmProbe.stdout}`, '前置探针 pnpm exec')

      fs.mkdirSync(TGZ_DIR, { recursive: true })

      // ── 1. 打包 6 个 tgz：oaspress 本地 pack；5 个 @oas-ui/* 依赖按 devDependencies
      // 钉住的版本从 npm registry 拉已发布 tarball（依赖已切 npm 正式版，peer 依赖
      // 本就从 npm 装——贴近真实用户安装形态，且 CI 单仓检出无需相邻 ui 仓）──
      const before = new Set(fs.readdirSync(TGZ_DIR))
      packOne(path.join(ROOT, 'packages', 'oaspress'), TGZ_DIR, 'oaspress')
      for (const pkg of ['core', 'i18n', 'icons', 'theme', 'ui']) {
        fetchRegistryTgz(pkg, pinnedUiVersion(pkg), TGZ_DIR)
      }
      const tgzFiles = fs.readdirSync(TGZ_DIR).filter((f) => f.endsWith('.tgz') && !before.has(f))
      check('打包出 6 个 tgz', tgzFiles.length === 6, JSON.stringify(tgzFiles))
      const byName = (scope: string, name: string) => tgzFiles.find((f) => f.startsWith(`${scope === '@oas-ui' ? 'oas-ui' : scope}-${name}-`))
      const tgz: Record<string, string | undefined> = {
        docs: tgzFiles.find((f) => f.startsWith('oaspress-')),
        core: byName('@oas-ui', 'core'),
        i18n: byName('@oas-ui', 'i18n'),
        icons: byName('@oas-ui', 'icons'),
        theme: byName('@oas-ui', 'theme'),
        ui: byName('@oas-ui', 'ui'),
      }
      for (const [key, file] of Object.entries(tgz)) {
        if (!file) throw new Error(`未找到 ${key} 的 tgz（实际：${tgzFiles.join(', ')}）`)
        tgz[key] = path.join(TGZ_DIR, file).replace(/\\/g, '/')
      }

      // ── 2. tgz 内 package.json 校验 ──
      const docsManifest = readTgzPackageJson(tgz.docs!)
      const docsDeps = { ...docsManifest.dependencies, ...docsManifest.peerDependencies }
      const leaked = Object.entries(docsDeps).filter(([, v]) => /\b(link|workspace):/.test(v))
      check('docs tgz 无 link:/workspace: 泄漏', leaked.length === 0, JSON.stringify(leaked))

      const workspaceProtocol = /\bworkspace:/
      const leaks: Record<string, Array<[string, string]>> = {}
      for (const key of ['core', 'i18n', 'icons', 'theme', 'ui']) {
        const manifest = readTgzPackageJson(tgz[key]!)
        const allDeps = { ...manifest.dependencies, ...manifest.devDependencies, ...manifest.peerDependencies }
        const hit = Object.entries(allDeps).filter(([, v]) => workspaceProtocol.test(v))
        if (hit.length > 0) leaks[key] = hit as Array<[string, string]>
      }
      if (Object.keys(leaks).length > 0) {
        console.log(`  [pack-smoke] tgz 内发现 workspace: 协议未重写：${JSON.stringify(leaks)}——改写临时副本后重打`)
        // pnpm pack 正常会把 workspace:* 重写为具体版本；此处兜底：解包改写重打，绝不流入 install
        for (const [key, hit] of Object.entries(leaks)) {
          const extractDir = path.join(TMP, 'tgz-rewrite', key)
          fs.mkdirSync(extractDir, { recursive: true })
          const ex = spawnSync('tar', ['-xzf', tgz[key]!, '-C', extractDir], { encoding: 'utf8', shell: false, timeout: 60_000 })
          if (ex.status !== 0) throw new Error(`解包 ${key} tgz 失败：${(ex.stderr ?? '').slice(0, 200)}`)
          const manifestPath = path.join(extractDir, 'package', 'package.json')
          const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
          for (const section of ['dependencies', 'devDependencies', 'peerDependencies']) {
            const deps = manifest[section]
            if (!deps) continue
            for (const [depName, value] of Object.entries(deps)) {
              if (!workspaceProtocol.test(value)) continue
              const depTgz = path.join(TGZ_DIR, tgzFiles.find((f) => f.startsWith(depName.replace('@oas-ui/', 'oas-ui-') + '-')) ?? '')
              const depManifest = depTgz ? readTgzPackageJson(depTgz) : { version: '0.0.0' }
              deps[depName] = `^${depManifest.version}`
            }
          }
          fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8')
          fs.rmSync(tgz[key]!, { force: true })
          const repack = runShell(`pnpm pack --ignore-scripts --pack-destination ${JSON.stringify(TGZ_DIR)}`, { cwd: path.join(extractDir, 'package'), timeoutMs: 120_000 })
          if (repack.status !== 0) throw new Error(`重打 ${key} 失败：${(repack.stderr || repack.stdout).slice(0, 300)}`)
          const renamed = fs.readdirSync(TGZ_DIR).find((f) => f.endsWith('.tgz') && f.startsWith(`oas-ui-${key}-`))
          if (renamed) tgz[key] = path.join(TGZ_DIR, renamed).replace(/\\/g, '/')
        }
        for (const key of Object.keys(leaks)) {
          const manifest = readTgzPackageJson(tgz[key]!)
          const allDeps = { ...manifest.dependencies, ...manifest.devDependencies, ...manifest.peerDependencies }
          check(`${key} tgz 重打后无 workspace: 泄漏`, Object.values(allDeps).every((v) => !workspaceProtocol.test(v)))
        }
      } else {
        check('5 个 oas-ui 包 tgz 依赖已重写为具体版本（无 workspace: 泄漏）', true)
      }

      // ── 3. init 生成骨架 + 依赖改写为本地 tgz ──
      const initRun = spawnSync(process.execPath, [CLI, 'init', SITE, '--title', 'Pack Smoke Site'], { encoding: 'utf8', shell: false, timeout: 60_000 })
      check('init 生成骨架 exit 0', initRun.status === 0, (initRun.stdout + initRun.stderr).slice(0, 300))
      const sitePkgPath = path.join(SITE, 'package.json')
      for (const rel of ['package.json', 'oaspress.config.ts', 'index.md', 'guide/getting-started.md']) {
        check(`骨架含 ${rel}`, fs.existsSync(path.join(SITE, ...rel.split('/'))))
      }
      check('骨架不含 assets/client.ts', !fs.existsSync(path.join(SITE, 'assets', 'client.ts')))

      const sitePkg = JSON.parse(fs.readFileSync(sitePkgPath, 'utf8'))
      sitePkg.dependencies['oaspress'] = `file:${tgz.docs}`
      sitePkg.dependencies['@oas-ui/ui'] = `file:${tgz.ui}`
      sitePkg.dependencies['@oas-ui/icons'] = `file:${tgz.icons}`
      sitePkg.dependencies['@oas-ui/theme'] = `file:${tgz.theme}`
      sitePkg.dependencies['@oas-ui/i18n'] = `file:${tgz.i18n}`
      sitePkg.dependencies['@oas-ui/core'] = `file:${tgz.core}`
      fs.writeFileSync(sitePkgPath, JSON.stringify(sitePkg, null, 2), 'utf8')
      // workspace 隔离 + overrides 作用域：
      // 1) TMP 根放一个 workspace 文件阻断 pnpm 向上找到源仓 pnpm-workspace.yaml；
      // 2) site 自成 workspace 根——pnpm 10+ 的 overrides 必须写在 workspace 根的
      //    pnpm-workspace.yaml（不再读 package.json 的 pnpm.overrides），否则 tgz 包的
      //    传递依赖会从 registry 拉到旧版本（曾致 build 时 i18n/slices 子路径解析失败）
      const overridesYaml = [
        'packages:',
        '  - .',
        'overrides:',
        `  '@oas-ui/core': 'file:${tgz.core}'`,
        `  '@oas-ui/i18n': 'file:${tgz.i18n}'`,
        `  '@oas-ui/icons': 'file:${tgz.icons}'`,
        `  '@oas-ui/theme': 'file:${tgz.theme}'`,
        `  '@oas-ui/ui': 'file:${tgz.ui}'`,
        '',
      ].join('\n')
      fs.writeFileSync(path.join(SITE, 'pnpm-workspace.yaml'), overridesYaml, 'utf8')
      fs.writeFileSync(path.join(TMP, 'pnpm-workspace.yaml'), 'packages:\n  - .\n', 'utf8')

      // ── 4. 外部干净安装 ──
      const install = runShell('pnpm install --no-frozen-lockfile', { cwd: SITE, timeoutMs: 240_000 })
      if (install.status !== 0) skipOnPackageManagerEnvError(`${install.stderr}\n${install.stdout}`, '外部目录 pnpm install')
      check('外部目录 pnpm install exit 0', install.status === 0, (install.stderr || install.stdout).slice(-400))
      if (install.status !== 0) throw new Error('install 失败，后续断言无意义')

      const realDocs = fs.realpathSync(path.join(SITE, 'node_modules', 'oaspress'))
      const realUi = fs.realpathSync(path.join(SITE, 'node_modules', '@oas-ui', 'ui'))
      const realCore = fs.realpathSync(path.join(SITE, 'node_modules', '@oas-ui', 'core'))
      // 硬断言：全部落在 site 自身 node_modules（.pnpm store）的真实解包目录（独立安装，
      // 非跨仓 link 到任何源码目录）
      const insideSiteStore = (real: string) => real.includes(`${path.sep}.pnpm${path.sep}`) || real.startsWith(path.join(SITE, 'node_modules'))
      check('oaspress 为真实解包目录（site store 内）', insideSiteStore(realDocs), realDocs)
      check('@oas-ui/ui 为真实解包目录（site store 内）', insideSiteStore(realUi), realUi)
      check('@oas-ui/core 为真实解包目录（site store 内）', insideSiteStore(realCore), realCore)
      const uiPkgJson = JSON.parse(fs.readFileSync(path.join(SITE, 'node_modules', '@oas-ui', 'ui', 'package.json'), 'utf8'))
      const uiHasSidenav = fs.existsSync(path.join(SITE, 'node_modules', '@oas-ui', 'ui', 'dist', 'navigation', 'sidenav', 'index.js'))
      check('安装树 ui 包含 sidenav 产物（非 npm 旧版）', uiPkgJson.name === '@oas-ui/ui' && uiHasSidenav, `version=${uiPkgJson.version} sidenav=${uiHasSidenav}`)
      // overrides 生效硬断言：ui 包的传递依赖（i18n / core）也必须锁定到钉住的 tgz 产物，
      // 而不是让 pnpm 自由解析出其他版本（曾致 build 时 i18n/slices 子路径解析失败）。
      // 不依赖 pnpm 内部 .pnpm 目录布局：从真实安装的 ui 包出发用 Node 标准模块解析
      // （createRequire + realpath）解析 i18n / core，断言三件事——
      //  ① ui 解析到的包目录 === 站点根 node_modules 的包目录（同一份 tgz 解包产物）；
      //  ② 该目录是 site 自身 store 的真实解包目录（独立安装，非跨仓 link）；
      //  ③ 安装树 version === devDependencies 钉住的版本。
      const requireFromUi = createRequire(path.join(realUi, 'package.json'))
      /** 从解析到的包入口文件向上找最近的同名包目录（与 npm linker 目录布局无关）。 */
      const packageDirOf = (requireFn: NodeRequire, specifier: string, expectedName: string) => {
        const entry = fs.realpathSync(requireFn.resolve(specifier))
        let dir = path.dirname(entry)
        for (;;) {
          const manifestPath = path.join(dir, 'package.json')
          if (fs.existsSync(manifestPath)) {
            const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
            if (manifest.name === expectedName) return dir
          }
          const parent = path.dirname(dir)
          if (parent === dir) throw new Error(`从 ${entry} 向上未找到 ${expectedName} 的 package.json`)
          dir = parent
        }
      }
      const rootI18nReal = fs.realpathSync(path.join(SITE, 'node_modules', '@oas-ui', 'i18n'))
      const rootCoreReal = fs.realpathSync(path.join(SITE, 'node_modules', '@oas-ui', 'core'))
      const sameDir = (a: string, b: string) => path.resolve(a) === path.resolve(b)
      const localTgzArtifact = (real: string) => insideSiteStore(real)
      const installedVersion = (pkgDir: string) => JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8')).version
      {
        const uiI18nDir = packageDirOf(requireFromUi, '@oas-ui/i18n', '@oas-ui/i18n')
        check('ui 包传递依赖 i18n 锁定到本地 tgz（overrides：ui 解析 = 站点根解析，且为本地解包目录）',
          sameDir(uiI18nDir, rootI18nReal) && localTgzArtifact(rootI18nReal), `ui→${uiI18nDir} root=${rootI18nReal}`)
      }
      {
        const uiCoreDir = packageDirOf(requireFromUi, '@oas-ui/core', '@oas-ui/core')
        check('ui 包传递依赖 core 锁定到本地 tgz（overrides：ui 解析 = 站点根解析，且为本地解包目录）',
          sameDir(uiCoreDir, rootCoreReal) && localTgzArtifact(rootCoreReal), `ui→${uiCoreDir} root=${rootCoreReal}`)
      }
      check('i18n / core 安装树 version = devDependencies 钉住版本（overrides 锁定生效）',
        installedVersion(rootI18nReal) === pinnedUiVersion('i18n') && installedVersion(rootCoreReal) === pinnedUiVersion('core'),
        `i18n=${installedVersion(rootI18nReal)}/${pinnedUiVersion('i18n')} core=${installedVersion(rootCoreReal)}/${pinnedUiVersion('core')}`)
      check('docs 包 styles.css / client/entry.js 落盘', fs.existsSync(path.join(SITE, 'node_modules', 'oaspress', 'dist', 'styles.css')) && fs.existsSync(path.join(SITE, 'node_modules', 'oaspress', 'dist', 'client', 'entry.js')))

      const siteCli = path.join(SITE, 'node_modules', 'oaspress', 'dist', 'cli.js')

      // ── 5. build ──
      const buildRun = spawnSync(process.execPath, [siteCli, 'build'], { cwd: SITE, encoding: 'utf8', shell: false, timeout: 180_000 })
      check('安装树 CLI build exit 0', buildRun.status === 0, (buildRun.stdout + buildRun.stderr).slice(-400))
      const distIndex = fs.readFileSync(path.join(SITE, 'dist', 'index.html'), 'utf8')
      const guideHtmlPath = path.join(SITE, 'dist', 'guide', 'getting-started', 'index.html')
      check('build 产物首页含 SSR 侧栏与样式 link', distIndex.includes('<oas-sidenav') && /<link rel="stylesheet" href="[^"]+\.css">/.test(distIndex))
      check('build 产物快速开始页存在且含侧栏', fs.existsSync(guideHtmlPath) && fs.readFileSync(guideHtmlPath, 'utf8').includes('<oas-sidenav'))

      // ── 6. preview（浏览器视觉与 console 断言）──
      const previewPort = await findFreePort()
      const preview = spawnNode([siteCli, 'preview', '--port', String(previewPort), '--host', '127.0.0.1'], SITE, 'preview')
      const previewReady = await waitForHttp(`http://127.0.0.1:${previewPort}/`)
      check('preview 服务器就绪（/ 200）', previewReady !== null)
      if (previewReady !== null) {
        try {
          const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
          const errors: string[] = []
          page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
          page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`) })
          await page.goto(`http://127.0.0.1:${previewPort}/`, { waitUntil: 'networkidle' })
          const state = await page.evaluate(() => {
            const shell = document.querySelector('.docs-shell')
            const rect = shell?.getBoundingClientRect()
            return { shellH: rect?.height ?? 0, bg: getComputedStyle(document.body).backgroundColor, nav: document.querySelector('oas-sidenav')?.classList.contains('is-enhanced') ?? false }
          })
          check('preview：壳层布局生效（高度 > 200）', state.shellH > 200, `h=${state.shellH}`)
          check('preview：背景非透明（主题 token 生效）', !['', 'rgba(0, 0, 0, 0)', 'transparent'].includes(state.bg), state.bg)
          check('preview：侧栏组件接管', state.nav)
          check('preview：console 零告警 + 无 pageerror', errors.length === 0, errors.slice(0, 3).join(' | '))
          await page.close()
        } finally {
          await stopAllChildren()
        }
      } else {
        await stopAllChildren()
      }

      // ── 7. dev：SPA 换页 + 内容热更新 ──
      const devPort = await findFreePort()
      const dev = spawnNode([siteCli, 'dev', '--port', String(devPort), '--host', '127.0.0.1'], SITE, 'dev')
      const devReady = await waitForHttp(`http://127.0.0.1:${devPort}/`)
      check('dev 服务器就绪（/ 200）', devReady !== null)
      if (devReady !== null) {
        try {
          const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
          const errors: string[] = []
          page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
          page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`) })
          await page.goto(`http://127.0.0.1:${devPort}/`, { waitUntil: 'networkidle' })
          const shellOk = await page.evaluate(() => {
            const rect = document.querySelector('.docs-shell')?.getBoundingClientRect()
            return (rect?.height ?? 0) > 200 && document.querySelector('oas-sidenav')?.classList.contains('is-enhanced')
          })
          check('dev：样式与侧栏完整', !!shellOk)
          await page.evaluate(() => { (window as any).__hmrMarker = 'keep' })
          await page.click('#docs-nav-desktop a.oas-sidenav-link[href="/guide/getting-started"]')
          await page.waitForFunction(() => location.pathname === '/guide/getting-started' && document.title.includes('快速开始'), null, { timeout: 15000 })
          const spaState = await page.evaluate(() => ({ path: location.pathname, title: document.title }))
          check('dev：点击侧栏「快速开始」SPA 跳转且标题更新', spaState.path === '/guide/getting-started' && spaState.title.includes('快速开始'), JSON.stringify(spaState))
          const marker = '独立安装热更新标记 ' + Date.now()
          // 当前页在 /guide/getting-started（内容热更新只换当前路由内容），
          // 因此修改当前页对应文件并断言标记出现
          const guidePath = path.join(SITE, 'guide', 'getting-started.md')
          const original = fs.readFileSync(guidePath, 'utf8')
          fs.writeFileSync(guidePath, `${original}\n${marker}\n`, 'utf8')
          try {
            await page.waitForFunction((m) => document.querySelector('main')?.textContent?.includes(m), marker, { timeout: 20000 })
            const kept = await page.evaluate(() => (window as any).__hmrMarker === 'keep')
            check('dev：修改当前页内容热更新出现标记（原地换内容不整页刷新）', kept, `marker=${kept}`)
          } finally {
            fs.writeFileSync(guidePath, original, 'utf8')
          }
          check('dev：console 零告警 + 无 pageerror', errors.length === 0, errors.slice(0, 3).join(' | '))
          await page.close()
        } finally {
          await stopAllChildren()
        }
      } else {
        await stopAllChildren()
      }

      // ── 8. init 边界（独立子临时目录）──
      const conflictDir = path.join(TMP, 'init-conflict')
      fs.mkdirSync(conflictDir, { recursive: true })
      const sentinel = '{ "sentinel": true }\n'
      fs.writeFileSync(path.join(conflictDir, 'package.json'), sentinel, 'utf8')
      const conflictRun = spawnSync(process.execPath, [CLI, 'init', conflictDir], { encoding: 'utf8', shell: false, timeout: 60_000 })
      check('init：非空目录无 --force 退出码非零', conflictRun.status !== 0, String(conflictRun.status))
      check('init：错误列出冲突并提示 --force', (conflictRun.stderr + conflictRun.stdout).includes('package.json') && (conflictRun.stderr + conflictRun.stdout).includes('--force'))
      check('init：哨兵文件原封未动', fs.readFileSync(path.join(conflictDir, 'package.json'), 'utf8') === sentinel)
      check('init：原子性——其余待生成文件零落盘', !fs.existsSync(path.join(conflictDir, 'oaspress.config.ts')) && !fs.existsSync(path.join(conflictDir, 'index.md')))
      const forceRun = spawnSync(process.execPath, [CLI, 'init', conflictDir, '--force'], { encoding: 'utf8', shell: false, timeout: 60_000 })
      check('init：--force 覆盖成功 exit 0', forceRun.status === 0, (forceRun.stdout + forceRun.stderr).slice(0, 200))
      check('init：--force 后不再含哨兵', !fs.readFileSync(path.join(conflictDir, 'package.json'), 'utf8').includes('sentinel'))
      const helpRun = spawnSync(process.execPath, [CLI, '--help'], { encoding: 'utf8', shell: false, timeout: 30_000 })
      check('--help 输出含 init 说明', helpRun.stdout.includes('oaspress init'))

      // ── 9. init 特殊字符标题 YAML 安全 + 重复位置参数拒绝 ──
      const yamlTitleDir = path.join(TMP, 'init-yaml-title')
      const specialTitle = '示例: 站点 #一'
      const ytRun = spawnSync(process.execPath, [CLI, 'init', yamlTitleDir, '--title', specialTitle], { encoding: 'utf8', shell: false, timeout: 60_000 })
      check('init：带冒号空格与 # 的 --title 生成成功 exit 0', ytRun.status === 0, (ytRun.stdout + ytRun.stderr).slice(0, 200))
      const distDirAbs = path.join(ROOT, 'packages', 'oaspress', 'dist')
      const { loadConfig: loadCfgFn } = await import(pathToFileURL(path.join(distDirAbs, 'config.js')).href)
      const { parseFrontmatter: parseFmFn } = await import(pathToFileURL(path.join(distDirAbs, 'markdown.js')).href)
      let yamlTitleOk = false
      let yamlTitleDetail = ''
      try {
        const loadedSpecial = await loadCfgFn(path.join(yamlTitleDir, 'oaspress.config.ts'), yamlTitleDir)
        const fm = parseFmFn(fs.readFileSync(path.join(yamlTitleDir, 'index.md'), 'utf8'))
        yamlTitleOk = loadedSpecial.config.title === specialTitle && fm.data.description.includes(specialTitle)
        yamlTitleDetail = JSON.stringify({ title: loadedSpecial.config.title, desc: fm.data.description })
      } catch (e: any) {
        yamlTitleDetail = String(e?.message ?? e)
      }
      check('init：特殊字符 --title 生成的配置与首页 YAML frontmatter 均解析正确且原样保留', yamlTitleOk, yamlTitleDetail)
      const twoPosRun = spawnSync(process.execPath, [CLI, 'init', '.', 'second-dir'], { cwd: TMP, encoding: 'utf8', shell: false, timeout: 30_000 })
      check('init：显式传 . 后再传第二个位置目录被拒绝（退出码非 0）', twoPosRun.status !== 0, `status=${twoPosRun.status}`)

      // ── 10. 自定义 assets/client.ts 入口：build 产物仍含基线 CSS 与 site.css 覆写 ──
      // 回归此前「自定义 client.ts 分支只打包用户 import，导致 build 丢基线 CSS」缺陷
      fs.mkdirSync(path.join(SITE, 'assets'), { recursive: true })
      fs.writeFileSync(
        path.join(SITE, 'assets', 'client.ts'),
        [
          "import { bootDocsClient } from 'oaspress/client'",
          "window.__customBootMarker = 'custom-ok'",
          'await bootDocsClient()',
          '',
        ].join('\n'),
        'utf8',
      )
      fs.writeFileSync(path.join(SITE, 'assets', 'site.css'), ':root { --docs-custom-flag: 42; }\n', 'utf8')
      const customBuildRun = spawnSync(process.execPath, [siteCli, 'build'], { cwd: SITE, encoding: 'utf8', shell: false, timeout: 180_000 })
      check('自定义 client.ts：外部站点 build exit 0（含默认死链检查）', customBuildRun.status === 0, (customBuildRun.stdout + customBuildRun.stderr).slice(-400))
      const builtCssText = fs.readdirSync(path.join(SITE, 'dist', 'assets'))
        .filter((f) => f.endsWith('.css'))
        .map((f) => fs.readFileSync(path.join(SITE, 'dist', 'assets', f), 'utf8'))
        .join('\n')
      const baseIdx = builtCssText.indexOf('.docs-social-link')
      const overrideIdx = builtCssText.indexOf('--docs-custom-flag')
      check('自定义 client.ts：build 产物 CSS 同时含基线样式与 site.css 覆写且顺序正确（基线在前）', baseIdx >= 0 && overrideIdx >= 0 && baseIdx < overrideIdx, `baseIdx=${baseIdx} overrideIdx=${overrideIdx}`)

      const customPreviewPort = await findFreePort()
      const customPreview = spawnNode([siteCli, 'preview', '--port', String(customPreviewPort), '--host', '127.0.0.1'], SITE, 'preview-custom')
      const customReady = await waitForHttp(`http://127.0.0.1:${customPreviewPort}/`)
      check('自定义 client.ts：preview 就绪（/ 200）', customReady !== null)
      if (customReady !== null) {
        try {
          const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
          const errors: string[] = []
          page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
          page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`) })
          await page.goto(`http://127.0.0.1:${customPreviewPort}/`, { waitUntil: 'networkidle' })
          const state = await page.evaluate(() => {
            const shell = document.querySelector('.docs-shell')
            const rect = shell?.getBoundingClientRect()
            return {
              marker: (window as any).__customBootMarker,
              flag: getComputedStyle(document.documentElement).getPropertyValue('--docs-custom-flag').trim(),
              shellH: rect?.height ?? 0,
              bg: getComputedStyle(document.body).backgroundColor,
              navEnhanced: document.querySelector('oas-sidenav')?.classList.contains('is-enhanced') ?? false,
            }
          })
          check('自定义 client.ts：preview 浏览器自定义入口执行且基线布局/主题样式完整不裸奔', state.marker === 'custom-ok' && state.flag === '42' && state.shellH > 200 && !['', 'rgba(0, 0, 0, 0)', 'transparent'].includes(state.bg) && state.navEnhanced, JSON.stringify(state))
          check('自定义 client.ts：preview 页面 console 零告警 + 无 pageerror', errors.length === 0, errors.slice(0, 3).join(' | '))
          await page.close()
        } finally {
          await stopAllChildren()
        }
      } else {
        await stopAllChildren()
      }
    } finally {
      await stopAllChildren()
      // pnpm 安装树为真实文件（非系统 store symlink），常规 rmSync 即可；个别只读文件重试
      try {
        fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 3, retryDelay: 300 })
      } catch { /* 尽力清理，下方校验兜底 */ }
      cleaned = !fs.existsSync(TMP)
      console.log(`[pack-smoke] 临时目录清理=${cleaned}，registry 钉住版本=${pinnedUiVersion('ui')}`)
    }
    // 原脚本对「TMP 残留」置退出码非 0，此处由 expect 承接
    expect(cleaned, '临时目录已清理').toBe(true)
  })
})
