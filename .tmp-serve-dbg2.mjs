import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createServer } from 'node:http'

const CLI = path.join(process.cwd(), 'packages', 'oaspress', 'dist', 'cli.js')
const TMP = mkdtempSync(path.join(tmpdir(), 'oaspress-serve-dbg2-'))
mkdirSync(TMP, { recursive: true })
writeFileSync(
  path.join(TMP, 'oaspress.config.ts'),
  ["export default {", "  title: 'serve-dbg2',", "  lang: 'zh-CN',", '  search: false,', '  sidebar: [{ text: "Guide", items: [{ text: "首页", link: "/" }] }],', '}'].join('\n'),
  'utf8',
)
const writeIndex = (marker) => writeFileSync(path.join(TMP, 'index.md'), `---\ntitle: 首页\n---\n\n${marker}\n`, 'utf8')
writeIndex('SERVE_DBG_A')

// 随机端口（彻底排除旧进程占用干扰）
const server = createServer()
const port = await new Promise((resolve, reject) => {
  server.once('error', reject)
  server.listen(0, '127.0.0.1', () => resolve(server.address().port))
})
await new Promise((r) => server.close(() => r()))
const base = `http://127.0.0.1:${port}`

const child = spawn(process.execPath, [CLI, 'serve', '--port', String(port), '--host', '127.0.0.1'], { cwd: TMP, stdio: ['ignore', 'pipe', 'pipe'] })
child.stdout.on('data', (c) => process.stdout.write('[srv-out] ' + c))
child.stderr.on('data', (c) => process.stdout.write('[srv-err] ' + c))

const get = async () => {
  try {
    const r = await fetch(`${base}/`)
    const t = await r.text()
    return `${r.status}:${t.includes('SERVE_DBG_B') ? 'B' : t.includes('SERVE_DBG_A') ? 'A' : '?'}`
  } catch (e) {
    return 'ERR:' + String(e.cause?.code || e.message).slice(0, 40)
  }
}

let sawA = false
for (let i = 0; i < 90; i++) {
  const r = await get()
  console.log('boot-poll', i, r)
  if (r.includes('A')) { sawA = true; break }
  await new Promise((r2) => setTimeout(r2, 400))
}
console.log('boot sawA:', sawA)
if (sawA) {
  writeIndex('SERVE_DBG_B')
  console.log('written B')
  let sawB = false
  for (let i = 0; i < 40; i++) {
    const r = await get()
    console.log('poll', i, r)
    if (r.includes('B')) { sawB = true; break }
    await new Promise((r2) => setTimeout(r2, 500))
  }
  console.log('sawB:', sawB)
}
child.kill()
try { rmSync(TMP, { recursive: true, force: true }) } catch {}
try { rmSync(path.join(tmpdir(), `oaspress-serve-${child.pid}`), { recursive: true, force: true }) } catch {}
process.exit(0)
