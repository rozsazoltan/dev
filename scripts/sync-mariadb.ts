import { createHash } from 'node:crypto'
import { appendFile, readFile, writeFile } from 'node:fs/promises'

const repo = 'mariadb-corporation/ai-plugins'
const path = 'opencode/dev-plugin/lib/cli-guard.ts'
const root = new URL('../plugins/opencode-mariadb/', import.meta.url)
const vendor = new URL('vendor/cli-guard.ts', root)
const notice = new URL('NOTICE', root)
const args = process.argv.slice(2)
if (args.length > 1 || (args.length && args[0] !== '--check')) {
  throw new Error('Usage: node scripts/sync-mariadb.mjs [--check]')
}

async function download(url: string): Promise<Response> {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) })
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  return response
}

const revision = process.env.MARIADB_GUARD_REVISION ??
  (await (await download(`https://api.github.com/repos/${repo}/commits/HEAD`)).json()).sha
if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error('Expected a full upstream commit SHA')
const response = await download(`https://raw.githubusercontent.com/${repo}/${revision}/${path}`)
const source = Buffer.from(await response.arrayBuffer())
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
