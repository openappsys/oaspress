import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createServer } from 'node:http'

const CLI = path.join(process.cwd(), 'packages', 'oaspress', 'dist', 'cli.js')
const TMP = mkdtempSync(path.join(tmpdir(), 'oaspress-serve-dbg-'))
mkdirSync(TMP, { recursive: true })
writeFileSync(
  path.join(TMP, 'oaspress.config.ts'),
  ["export default {", "  title: 'serve-dbg',", "  lang: 'zh-CN',", '  search: false,', '  sidebar: [{ text: "Guide", items: [{ text: "首页", link: "/" }] }],', '}'].join('\n'),
  'utf8',
)
const writeIndex = (marker) => writeFileSync(path.join(TMP, 'index.md'), `---\ntitle: 首页\n---\n\n${marker}\n`, 'utf8')
writeIndex('SERVE_DBG_A')

const child = spawn(process.execPath, [CLI, 'serve', '--port', '4620', '--host', '127.0.0.1'], { cwd: TMP, stdio: ['ignore', 'pipe', 'pipe'] })
child.stdout.on('data', (c) => process.stdout.write('[srv-out] ' + c))
child.stderr.on('data', (c) => process.stdout.write('[srv-err] ' + c))

const base = 'http://127.0.0.1:4620'
const get = async () => {
  try {
    const r = await fetch(`${base}/`)
    const t = await r.text()
    return `${r.status}:${t.includes('SERVE_DBG_B') ? 'B' : t.includes('SERVE_DBG_A') ? 'A' : '?'}`
  } catch {
    return 'ERR'
  }
}

let ready = false
for (let i = 0; i < 60; i++) {
  const r = await get()
  if (r.includes('A')) { ready = true; break }
  await new Promise((r2) => setTimeout(r2, 300))
}
console.log('ready:', ready)
writeIndex('SERVE_DBG_B')
console.log('written B')
let sawB = false
for (let i = 0; i < 30; i++) {
  const r = await get()
  console.log('poll', i, r)
  if (r.includes('B')) { sawB = true; break }
  await new Promise((r2) => setTimeout(r2, 500))
}
console.log('sawB:', sawB)
child.kill()
try { rmSync(TMP, { recursive: true, force: true }) } catch {}
process.exit(0)
