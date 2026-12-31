import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const repo = 'mariadb-corporation/ai-plugins'
const path = 'opencode/dev-plugin/lib/cli-guard.ts'
const root = new URL('../plugins/opencode-mariadb/', import.meta.url)
const vendor = new URL('vendor/cli-guard.ts', root)
const notice = new URL('NOTICE', root)
const args = process.argv.slice(2)
if (args.length > 1 || (args.length && args[0] !== '--check')) {
  throw new Error('Usage: node scripts/sync-mariadb.mjs [--check]')
}

async function readGuard(pin = process.env.MARIADB_GUARD_REVISION) {
  if (pin !== undefined && !/^[a-f0-9]{40}$/.test(pin)) throw new Error('Expected a full upstream commit SHA')
  const cwd = await mkdtemp(join(tmpdir(), 'mariadb-guard-'))
  const git = (...args: string[]) => execFileSync('git', args, {
    cwd, timeout: 30000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  })
  try {
    git('init', '--quiet', '--bare', '--object-format=sha1')
    for (let attempt = 1; ; attempt++) {
      try {
        git('fetch', '--quiet', '--depth=1', '--no-tags', `https://github.com/${repo}.git`, pin ?? 'HEAD')
        break
      } catch (error) {
        if (attempt === 3) throw error
        console.warn(`Guard fetch failed (attempt ${attempt}/3); retrying`)
        await delay(attempt * 1000)
      }
    }
    const revision = git('rev-parse', '--verify', 'FETCH_HEAD^{commit}').toString().trim()
    if (pin !== undefined && pin !== revision) throw new Error('Unexpected upstream commit SHA')
    return { revision, source: git('cat-file', 'blob', `${revision}:${path}`) }
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
}

const { revision, source } = await readGuard()
const text = source.toString()
if (!text.includes('GNU General Public License, version 2.0') || !text.includes('export function findClient(')) {
  throw new Error('Unexpected MariaDB Guard license or API; review upstream manually')
}

const current = await readFile(vendor)
const metadata = await readFile(notice, 'utf8')
const pin = metadata.match(/^https:\/\/github\.com\/mariadb-corporation\/ai-plugins\/blob\/([a-f0-9]{40})\/opencode\/dev-plugin\/lib\/cli-guard\.ts$/m)
const digest = metadata.match(/Vendored source SHA-256:\r?\n([a-f0-9]{64})$/m)
if (!pin || !digest) throw new Error('Unexpected NOTICE format')

const hash = createHash('sha256').update(source).digest('hex')
// Unrelated upstream commits must not generate update PRs.
if (current.equals(source) && digest[1] === hash) {
  console.log(`MariaDB Guard is current (${pin[1]})`)
} else if (args[0] === '--check') {
  console.error(`MariaDB Guard or NOTICE differs from ${revision}`)
  process.exitCode = 1
} else {
  await writeFile(vendor, source)
  await writeFile(notice, metadata.replace(pin[1], revision).replace(digest[1], hash))
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `revision=${revision}\n`)
  console.log(`Updated MariaDB Guard to ${revision} (${hash})`)
}
